import { equals } from "../deep-equal";
import type { MatcherContext } from "./context";

const describeThrowMatcher = (
	ctx: MatcherContext,
	matcher: unknown,
): string => {
	if (matcher === undefined) return "";
	if (matcher instanceof RegExp) return ` matching ${matcher.toString()}`;
	return ` matching ${ctx.fmt(matcher)}`;
};

const messageOf = (thrown: unknown): string =>
	thrown instanceof Error ? thrown.message : String(thrown);

/**
 * Decides whether a thrown value satisfies the argument given to `toThrow`.
 * Supports a substring, a `RegExp`, an error class, and an `Error` instance
 * compared by message.
 */
const throwMatches = (thrown: unknown, matcher: unknown): boolean => {
	if (matcher === undefined) return true;
	const message = messageOf(thrown);
	if (typeof matcher === "string") return message.includes(matcher);
	if (matcher instanceof RegExp) return matcher.test(message);
	if (matcher instanceof Error) return message === matcher.message;
	if (typeof matcher === "function") {
		return thrown instanceof (matcher as new (...a: never[]) => unknown);
	}
	return equals(thrown, matcher, "loose");
};

interface ThrowOutcome {
	readonly threw: boolean;
	readonly thrown: unknown;
}

/**
 * Runs the received value as a function, or accepts a pre-thrown error. Bun
 * allows `expect(errorValue).toThrow()` as well as `expect(fn).toThrow()`.
 */
const runForThrow = (ctx: MatcherContext, name: string): ThrowOutcome => {
	if (typeof ctx.actual !== "function") {
		if (ctx.actual instanceof Error) {
			return { threw: true, thrown: ctx.actual };
		}
		ctx.fail(
			name,
			ctx.actual,
			"<function>",
			`expected a function, got ${ctx.fmt(ctx.actual)}`,
		);
	}
	try {
		(ctx.actual as () => unknown)();
		return { threw: false, thrown: undefined };
	} catch (err) {
		return { threw: true, thrown: err };
	}
};

/**
 * Equality, throwing, and the two escape hatches (`pass` / `fail`).
 */
export const coreMatchers = (ctx: MatcherContext) => {
	const toThrow = (expected?: unknown): void => {
		const name = "toThrow";
		const { threw, thrown } = runForThrow(ctx, name);

		if (ctx.negated) {
			if (threw && throwMatches(thrown, expected)) {
				ctx.fail(
					name,
					thrown,
					expected,
					`expected function not to throw${describeThrowMatcher(ctx, expected)}, but it threw ${ctx.fmt(thrown)}`,
				);
			}
			return;
		}

		if (!threw) {
			ctx.fail(
				name,
				undefined,
				expected,
				`expected function to throw${describeThrowMatcher(ctx, expected)}`,
			);
		}
		if (!throwMatches(thrown, expected)) {
			ctx.fail(
				name,
				messageOf(thrown),
				expected,
				`expected error${describeThrowMatcher(ctx, expected)}, got ${ctx.fmt(messageOf(thrown))}`,
			);
		}
	};

	return {
		toBe: (expected: unknown): void => {
			ctx.check(
				Object.is(ctx.actual, expected),
				"toBe",
				expected,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be ${ctx.fmt(expected)}`,
			);
		},

		toEqual: (expected: unknown): void => {
			ctx.check(
				equals(ctx.actual, expected, "loose"),
				"toEqual",
				expected,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to equal ${ctx.fmt(expected)}`,
			);
		},

		toStrictEqual: (expected: unknown): void => {
			ctx.check(
				equals(ctx.actual, expected, "strict"),
				"toStrictEqual",
				expected,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to strictly equal ${ctx.fmt(expected)}`,
			);
		},

		toMatchObject: (subset: object): void => {
			ctx.check(
				equals(ctx.actual, subset, "subset"),
				"toMatchObject",
				subset,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to match object ${ctx.fmt(subset)}`,
			);
		},

		toBeOneOf: (expected: Iterable<unknown>): void => {
			const candidates = [...expected];
			ctx.check(
				candidates.some((c) => equals(ctx.actual, c, "loose")),
				"toBeOneOf",
				candidates,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be one of ${ctx.fmt(candidates)}`,
			);
		},

		toSatisfy: (predicate: (value: unknown) => boolean): void => {
			ctx.check(
				predicate(ctx.actual) === true,
				"toSatisfy",
				predicate,
				() =>
					`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to satisfy ${ctx.fmt(predicate)}`,
			);
		},

		toThrow,
		toThrowError: toThrow,

		pass: (message?: string): void => {
			if (!ctx.negated) return;
			ctx.fail(
				"pass",
				ctx.actual,
				undefined,
				message ?? "expected not to pass",
			);
		},

		fail: (message?: string): void => {
			if (ctx.negated) return;
			ctx.fail("fail", ctx.actual, undefined, message ?? "fail() was called");
		},
	};
};
