import { deepEqual } from "./deep-equal";
import { safeStringify } from "./safe-stringify";

export class AssertionError extends Error {
	override readonly name = "AssertionError";
	readonly matcherName: string;
	readonly actual: unknown;
	readonly expected: unknown;

	constructor(
		message: string,
		matcherName: string,
		actual: unknown,
		expected: unknown,
	) {
		super(message);
		this.matcherName = matcherName;
		this.actual = actual;
		this.expected = expected;
	}
}

interface CoreMatchers {
	toBe(expected: unknown): void;
	toEqual(expected: unknown): void;
	toBeUndefined(): void;
	toBeDefined(): void;
	toBeNull(): void;
	toBeNaN(): void;
	toBeTruthy(): void;
	toBeFalsy(): void;
	toBeInstanceOf(ctor: new (...args: never) => unknown): void;
	toContain(item: unknown): void;
	toHaveLength(n: number): void;
	toThrow(matcher?: unknown): void;
	toBeGreaterThan(n: number | bigint): void;
	toBeGreaterThanOrEqual(n: number | bigint): void;
	toBeLessThan(n: number | bigint): void;
	toBeLessThanOrEqual(n: number | bigint): void;
	toBeCloseTo(expected: number, numDigits?: number): void;
	toMatch(pattern: RegExp | string): void;
}

export interface Matchers extends CoreMatchers {
	readonly not: CoreMatchers;
}

/** Jest/Bun default for `toBeCloseTo`: compare two decimal digits. */
const DEFAULT_CLOSE_TO_DIGITS = 2 as const;

const matchersFor = (
	actual: unknown,
	negated: boolean,
	label?: string,
): Matchers => {
	const not = negated ? "not " : "";
	const fmt = safeStringify;

	const fail = (
		matcherName: string,
		actualValue: unknown,
		expected: unknown,
		message: string,
	): never => {
		throw new AssertionError(
			label === undefined ? message : `${label}: ${message}`,
			matcherName,
			actualValue,
			expected,
		);
	};

	const check = (
		passed: boolean,
		matcherName: string,
		expected: unknown,
		describePass: () => string,
	): void => {
		const ok = negated ? !passed : passed;
		if (ok) return;
		fail(matcherName, actual, expected, describePass());
	};

	const base: CoreMatchers = {
		toBe: (expected) => {
			check(
				Object.is(actual, expected),
				"toBe",
				expected,
				() => `expected ${fmt(actual)} ${not}to be ${fmt(expected)}`,
			);
		},
		toEqual: (expected) => {
			check(
				deepEqual(actual, expected),
				"toEqual",
				expected,
				() => `expected ${fmt(actual)} ${not}to equal ${fmt(expected)}`,
			);
		},
		toBeUndefined: () => {
			check(
				actual === undefined,
				"toBeUndefined",
				undefined,
				() => `expected ${fmt(actual)} ${not}to be undefined`,
			);
		},
		toBeDefined: () => {
			check(
				actual !== undefined,
				"toBeDefined",
				"<defined>",
				() => `expected ${fmt(actual)} ${not}to be defined`,
			);
		},
		toBeNull: () => {
			check(
				actual === null,
				"toBeNull",
				null,
				() => `expected ${fmt(actual)} ${not}to be null`,
			);
		},
		toBeNaN: () => {
			check(
				typeof actual === "number" && Number.isNaN(actual),
				"toBeNaN",
				NaN,
				() => `expected ${fmt(actual)} ${not}to be NaN`,
			);
		},
		toBeTruthy: () => {
			check(
				Boolean(actual),
				"toBeTruthy",
				"<truthy>",
				() => `expected ${fmt(actual)} ${not}to be truthy`,
			);
		},
		toBeFalsy: () => {
			check(
				!actual,
				"toBeFalsy",
				"<falsy>",
				() => `expected ${fmt(actual)} ${not}to be falsy`,
			);
		},
		toBeInstanceOf: (ctor) => {
			const passed =
				typeof ctor === "function" &&
				actual instanceof (ctor as new (...args: unknown[]) => unknown);
			check(
				passed,
				"toBeInstanceOf",
				(ctor as { name?: string }).name ?? "<ctor>",
				() =>
					`expected ${fmt(actual)} ${not}to be instance of ${(ctor as { name?: string }).name ?? "<ctor>"}`,
			);
		},
		toContain: (item) => {
			let passed = false;
			if (typeof actual === "string") passed = actual.includes(String(item));
			else if (Array.isArray(actual))
				passed = actual.some((a) => Object.is(a, item));
			else if (actual instanceof Set) passed = actual.has(item);
			else if (
				actual !== null &&
				actual !== undefined &&
				Symbol.iterator in (actual as object)
			) {
				for (const v of actual as Iterable<unknown>) {
					if (Object.is(v, item)) {
						passed = true;
						break;
					}
				}
			}
			check(
				passed,
				"toContain",
				item,
				() => `expected ${fmt(actual)} ${not}to contain ${fmt(item)}`,
			);
		},
		toHaveLength: (n) => {
			const len = (actual as { length?: unknown } | null | undefined)?.length;
			const ok = negated ? len !== n : len === n;
			if (ok) return;
			fail(
				"toHaveLength",
				len,
				n,
				`expected length ${fmt(len)} ${not}to be ${fmt(n)}`,
			);
		},
		toThrow: (matcher) => {
			if (typeof actual !== "function") {
				fail(
					"toThrow",
					actual,
					matcher,
					`expected a function, got ${fmt(actual)}`,
				);
			}
			let thrown: unknown;
			let didThrow = false;
			try {
				(actual as () => unknown)();
			} catch (err) {
				didThrow = true;
				thrown = err;
			}
			if (negated) {
				if (didThrow) {
					fail(
						"toThrow",
						thrown,
						matcher,
						`expected function not to throw, but it threw ${fmt(thrown)}`,
					);
				}
				return;
			}
			if (!didThrow) {
				fail("toThrow", undefined, matcher, "expected function to throw");
			}
			if (matcher === undefined) return;
			const errMessage =
				thrown instanceof Error ? thrown.message : String(thrown);
			if (typeof matcher === "string") {
				if (!errMessage.includes(matcher)) {
					fail(
						"toThrow",
						errMessage,
						matcher,
						`expected error message to contain ${fmt(matcher)}, got ${fmt(errMessage)}`,
					);
				}
			} else if (matcher instanceof RegExp) {
				if (!matcher.test(errMessage)) {
					fail(
						"toThrow",
						errMessage,
						matcher,
						`expected error message to match ${matcher}, got ${fmt(errMessage)}`,
					);
				}
			} else if (typeof matcher === "function") {
				if (
					!(thrown instanceof (matcher as new (...args: unknown[]) => unknown))
				) {
					const ctorName = (matcher as { name?: string }).name ?? "<ctor>";
					fail(
						"toThrow",
						thrown,
						matcher,
						`expected error to be instance of ${ctorName}, got ${fmt(thrown)}`,
					);
				}
			}
		},
		toBeGreaterThan: (n) => {
			check(
				(actual as number | bigint) > n,
				"toBeGreaterThan",
				n,
				() => `expected ${fmt(actual)} ${not}to be greater than ${fmt(n)}`,
			);
		},
		toBeGreaterThanOrEqual: (n) => {
			check(
				(actual as number | bigint) >= n,
				"toBeGreaterThanOrEqual",
				n,
				() => `expected ${fmt(actual)} ${not}to be >= ${fmt(n)}`,
			);
		},
		toBeLessThan: (n) => {
			check(
				(actual as number | bigint) < n,
				"toBeLessThan",
				n,
				() => `expected ${fmt(actual)} ${not}to be less than ${fmt(n)}`,
			);
		},
		toBeLessThanOrEqual: (n) => {
			check(
				(actual as number | bigint) <= n,
				"toBeLessThanOrEqual",
				n,
				() => `expected ${fmt(actual)} ${not}to be <= ${fmt(n)}`,
			);
		},
		toBeCloseTo: (expected, numDigits = DEFAULT_CLOSE_TO_DIGITS) => {
			if (typeof actual !== "number") {
				fail(
					"toBeCloseTo",
					actual,
					expected,
					`expected a number, got ${fmt(actual)}`,
				);
			}
			const received = actual as number;
			// Jest semantics: `numDigits` is a number of decimal digits, not a
			// tolerance. The pair matches when the difference is below half a unit
			// in the last compared place. Infinities only match themselves.
			const tolerance = 10 ** -numDigits / 2;
			const difference = Math.abs(received - expected);
			const passed =
				received === Number.POSITIVE_INFINITY ||
				received === Number.NEGATIVE_INFINITY ||
				expected === Number.POSITIVE_INFINITY ||
				expected === Number.NEGATIVE_INFINITY
					? received === expected
					: difference < tolerance;
			check(
				passed,
				"toBeCloseTo",
				expected,
				() =>
					`expected ${fmt(actual)} ${not}to be close to ${fmt(expected)} (precision: ${numDigits} digits, difference: ${fmt(difference)})`,
			);
		},
		toMatch: (pattern) => {
			const str = String(actual);
			const passed =
				pattern instanceof RegExp ? pattern.test(str) : str.includes(pattern);
			check(
				passed,
				"toMatch",
				pattern,
				() =>
					`expected ${fmt(actual)} ${not}to match ${pattern instanceof RegExp ? pattern.toString() : fmt(pattern)}`,
			);
		},
	};

	return {
		...base,
		get not(): CoreMatchers {
			return matchersFor(actual, !negated, label);
		},
	};
};

/**
 * `expect` for browser tests. The optional second argument is the custom
 * failure label that `bun:test` supports, and it prefixes the failure message.
 */
export const expect = (actual: unknown, label?: string): Matchers =>
	matchersFor(actual, false, label);
