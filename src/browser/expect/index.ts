import type {
	AsymmetricMatchers,
	Matchers as BunMatchers,
	Expect,
	ExpectExtendMatchers,
} from "bun:test";
import { equals } from "../deep-equal";
import { safeStringify } from "../safe-stringify";
import { addSnapshotSerializer, type SnapshotSerializer } from "../snapshots";
import {
	Any,
	Anything,
	ArrayContaining,
	CloseTo,
	ObjectContaining,
	StringContaining,
	StringMatching,
	UnsupportedAsync,
} from "./asymmetric";
import {
	AssertionError,
	type ChainKind,
	countAssertion,
	createContext,
	type MatcherContext,
	type MatcherContextOptions,
	setExpectedAssertions,
	setHasAssertions,
} from "./context";
import { collectionMatchers } from "./matchers-collection";
import { coreMatchers } from "./matchers-core";
import { mockMatchers } from "./matchers-mock";
import { snapshotMatchers } from "./matchers-snapshot";
import { valueMatchers } from "./matchers-value";

export { AssertionError } from "./context";

/** The full matcher surface, taken straight from Bun's own declarations. */
export type Matchers = BunMatchers<unknown>;

type MatcherFn = (...args: never[]) => unknown;
type MatcherRecord = Record<string, MatcherFn>;

/** Result shape a custom matcher registered through `expect.extend` returns. */
interface CustomMatcherResult {
	readonly pass: boolean;
	readonly message?: string | (() => string);
}

type CustomMatcher = (
	this: unknown,
	received: unknown,
	...args: unknown[]
) => CustomMatcherResult;

const customMatchers = new Map<string, CustomMatcher>();

const messageOf = (result: CustomMatcherResult): string => {
	const { message } = result;
	if (message === undefined) return "custom matcher failed";
	return typeof message === "function" ? message() : message;
};

const customMatcherContext = (ctx: MatcherContext): object => ({
	isNot: ctx.negated,
	promise: ctx.chain ?? "",
	equals: (a: unknown, b: unknown): boolean => equals(a, b, "loose"),
	utils: {
		printExpected: safeStringify,
		printReceived: safeStringify,
		stringify: safeStringify,
	},
});

const bindCustomMatchers = (ctx: MatcherContext): MatcherRecord => {
	const out: MatcherRecord = {};
	for (const [name, impl] of customMatchers) {
		out[name] = ((...args: unknown[]): void => {
			const result = impl.call(customMatcherContext(ctx), ctx.actual, ...args);
			const ok = ctx.negated ? !result.pass : result.pass;
			if (ok) return;
			ctx.fail(name, ctx.actual, args[0], messageOf(result));
		}) as MatcherFn;
	}
	return out;
};

/**
 * Counts every matcher call so `expect.assertions(n)` can be verified after
 * the test. Wrapping once here beats a counter call inside 80 matchers.
 */
const counted = (matchers: MatcherRecord): MatcherRecord => {
	const out: MatcherRecord = {};
	for (const [name, fn] of Object.entries(matchers)) {
		out[name] = ((...args: never[]): unknown => {
			countAssertion();
			return fn(...args);
		}) as MatcherFn;
	}
	return out;
};

/**
 * Keys that must not throw when read on the matcher object. Promise
 * resolution probes `then`, and the runtime probes `Symbol.toPrimitive` when
 * a matcher object ends up in a template literal.
 */
const PASSTHROUGH_KEYS = new Set<PropertyKey>(["then", "catch", "finally"]);

/**
 * Turns a typo into a named error instead of `undefined is not a function`.
 */
const guarded = (matchers: MatcherRecord, chain: ChainKind | undefined) =>
	new Proxy(matchers, {
		get: (target, prop, receiver) => {
			if (typeof prop === "symbol" || PASSTHROUGH_KEYS.has(prop)) {
				return Reflect.get(target, prop, receiver) as unknown;
			}
			if (prop in target) return Reflect.get(target, prop, receiver) as unknown;
			throw new Error(
				`expect(...)${chain === undefined ? "" : `.${chain}`}.${String(prop)} is not a matcher in use-browser. ` +
					"Check the spelling, or open an issue at " +
					"https://github.com/jadujoel/use-browser if bun:test supports it.",
			);
		},
	});

/**
 * The built-in matcher table. Its inferred type is what `parity.ts` compares
 * against Bun's declarations, so it must stay free of index signatures —
 * custom matchers are merged separately.
 */
const assemble = (ctx: MatcherContext) => ({
	...coreMatchers(ctx),
	...valueMatchers(ctx),
	...collectionMatchers(ctx),
	...mockMatchers(ctx),
	...snapshotMatchers(ctx),
});

export type AssembledMatchers = ReturnType<typeof assemble>;

const buildMatchers = (options: MatcherContextOptions): Matchers => {
	const ctx = createContext(options);
	const base: MatcherRecord = {
		...(assemble(ctx) as unknown as MatcherRecord),
		...bindCustomMatchers(ctx),
	};

	const withChains = counted(base);
	Object.defineProperties(withChains, {
		not: {
			get: () =>
				buildMatchers({ ...options, negated: !(options.negated ?? false) }),
			enumerable: false,
		},
		resolves: {
			get: () => asyncMatchers({ ...options, chain: "resolves" }),
			enumerable: false,
		},
		rejects: {
			get: () => asyncMatchers({ ...options, chain: "rejects" }),
			enumerable: false,
		},
	});

	return guarded(withChains, options.chain) as unknown as Matchers;
};

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
	typeof (value as { then?: unknown } | null | undefined)?.then === "function";

/**
 * Settles the received promise for a `.resolves` / `.rejects` chain.
 *
 * @throws {AssertionError} when the promise settles the wrong way, or when the
 *   received value is not a promise at all.
 */
const settle = async (
	options: MatcherContextOptions,
	chain: ChainKind,
): Promise<unknown> => {
	const label = options.label === undefined ? "" : `${options.label}: `;
	if (!isThenable(options.actual)) {
		throw new AssertionError(
			`${label}expected a promise for .${chain}, got ${safeStringify(options.actual)}`,
			chain,
			options.actual,
			"<promise>",
		);
	}
	if (chain === "resolves") {
		try {
			return await options.actual;
		} catch (err) {
			throw new AssertionError(
				`${label}expected promise to resolve, but it rejected with ${safeStringify(err)}`,
				"resolves",
				err,
				"<resolved>",
			);
		}
	}
	let resolved: unknown;
	try {
		resolved = await options.actual;
	} catch (err) {
		return err;
	}
	throw new AssertionError(
		`${label}expected promise to reject, but it resolved with ${safeStringify(resolved)}`,
		"rejects",
		resolved,
		"<rejected>",
	);
};

/**
 * `.resolves` / `.rejects`. Every matcher on the chain returns a promise, so
 * the assertion must be awaited — the same rule Bun and Jest apply.
 */
const asyncMatchers = (options: MatcherContextOptions): Matchers => {
	const chain = options.chain ?? "resolves";
	const handler: ProxyHandler<MatcherRecord> = {
		get: (target, prop, receiver) => {
			if (typeof prop === "symbol" || PASSTHROUGH_KEYS.has(prop)) {
				return Reflect.get(target, prop, receiver) as unknown;
			}
			if (prop === "not") {
				return asyncMatchers({
					...options,
					negated: !(options.negated ?? false),
				});
			}
			return (...args: unknown[]): Promise<void> =>
				settle(options, chain).then((value) => {
					const matchers = buildMatchers({
						...options,
						actual: value,
						chain,
					}) as unknown as MatcherRecord;
					const fn = matchers[prop];
					if (typeof fn !== "function") {
						throw new Error(
							`expect(...).${chain}.${prop} is not a matcher in use-browser.`,
						);
					}
					(fn as (...a: unknown[]) => unknown)(...args);
				});
		},
	};
	return new Proxy({} as MatcherRecord, handler) as unknown as Matchers;
};

const asymmetricFactories = (inverse: boolean) => ({
	any: (ctor: Parameters<AsymmetricMatchers["any"]>[0]) =>
		Any.of(ctor as never),
	anything: () => Anything.create(),
	arrayContaining: (arr: readonly unknown[]) =>
		ArrayContaining.of(arr, inverse),
	objectContaining: (obj: object) => ObjectContaining.of(obj, inverse),
	stringContaining: (str: string) => StringContaining.of(str, inverse),
	stringMatching: (str: string | RegExp) => StringMatching.of(str, inverse),
	closeTo: (num: number, numDigits?: number) =>
		CloseTo.of(num, numDigits, inverse),
});

const expectImpl = (actual?: unknown, customFailMessage?: string): Matchers =>
	buildMatchers(
		customFailMessage === undefined
			? { actual }
			: { actual, label: customFailMessage },
	);

type AsyncKind = "resolvesTo" | "rejectsTo";

/**
 * `expect.resolvesTo.*` and `expect.rejectsTo.*` build matchers that would
 * have to settle a promise inside a synchronous comparison. Every factory
 * returns the matcher that reports that limitation when it is consulted.
 */
const unsupportedFactories = (kind: AsyncKind) => ({
	any: () => UnsupportedAsync.of(kind),
	anything: () => UnsupportedAsync.of(kind),
	arrayContaining: () => UnsupportedAsync.of(kind),
	objectContaining: () => UnsupportedAsync.of(kind),
	stringContaining: () => UnsupportedAsync.of(kind),
	stringMatching: () => UnsupportedAsync.of(kind),
	closeTo: () => UnsupportedAsync.of(kind),
});

/** Mirror of Bun's (unexported) `ExpectNot`. */
interface NegatedAsymmetrics {
	resolvesTo: NegatedAsymmetrics;
	rejectsTo: NegatedAsymmetrics;
	arrayContaining(arr: readonly unknown[]): unknown;
	objectContaining(obj: object): unknown;
	stringContaining(str: string): unknown;
	stringMatching(str: string | RegExp): unknown;
	closeTo(num: number, numDigits?: number): unknown;
}

const negatedAsync = (kind: AsyncKind): NegatedAsymmetrics => ({
	...unsupportedFactories(kind),
	get resolvesTo(): NegatedAsymmetrics {
		return negatedAsync("resolvesTo");
	},
	get rejectsTo(): NegatedAsymmetrics {
		return negatedAsync("rejectsTo");
	},
});

const expectNot: NegatedAsymmetrics = {
	...asymmetricFactories(true),
	get resolvesTo(): NegatedAsymmetrics {
		return negatedAsync("resolvesTo");
	},
	get rejectsTo(): NegatedAsymmetrics {
		return negatedAsync("rejectsTo");
	},
};

const statics = {
	...asymmetricFactories(false),
	not: expectNot,
	resolvesTo: unsupportedFactories("resolvesTo"),
	rejectsTo: unsupportedFactories("rejectsTo"),
	extend: <M>(matchers: ExpectExtendMatchers<M>): void => {
		const entries = Object.entries(matchers as Record<string, CustomMatcher>);
		for (const [name, impl] of entries) {
			customMatchers.set(name, impl);
		}
	},
	/** @throws {AssertionError} always. */
	unreachable: (message?: string | Error): never => {
		if (message instanceof Error) throw message;
		throw new AssertionError(
			message ?? "reached unreachable code",
			"unreachable",
			undefined,
			undefined,
		);
	},
	addSnapshotSerializer: (serializer: SnapshotSerializer): void => {
		addSnapshotSerializer(serializer);
	},
	hasAssertions: (): void => {
		setHasAssertions();
	},
	assertions: (neededAssertions: number): void => {
		setExpectedAssertions(neededAssertions);
	},
};

/**
 * `expect` for browser tests. The optional second argument is the custom
 * failure label that `bun:test` supports, and it prefixes the failure message.
 */
export const expect = Object.assign(expectImpl, statics) as unknown as Expect;
