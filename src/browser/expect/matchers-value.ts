import type { MatcherContext } from "./context";

const DEFAULT_CLOSE_TO_DIGITS = 2 as const;

type TypeOfName =
	| "bigint"
	| "boolean"
	| "function"
	| "number"
	| "object"
	| "string"
	| "symbol"
	| "undefined";

/** Builds a no-argument predicate matcher with a uniform failure message. */
const predicate = (
	ctx: MatcherContext,
	name: string,
	description: string,
	test: (value: unknown) => boolean,
): (() => void) => {
	return () => {
		ctx.check(
			test(ctx.actual),
			name,
			description,
			() => `expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be ${description}`,
		);
	};
};

const isEmptyValue = (value: unknown): boolean => {
	if (typeof value === "string") return value.length === 0;
	if (Array.isArray(value)) return value.length === 0;
	if (value instanceof Map || value instanceof Set) return value.size === 0;
	if (typeof value === "object" && value !== null) {
		if (Symbol.iterator in (value as object)) {
			for (const _ of value as Iterable<unknown>) return false;
			return true;
		}
		return Reflect.ownKeys(value as object).length === 0;
	}
	return false;
};

const countOccurrences = (haystack: string, needle: string): number =>
	needle.length === 0 ? 0 : haystack.split(needle).length - 1;

const stripWhitespace = (value: string): string => value.replace(/\s+/g, "");

/**
 * Reads `actual` as a string, failing the matcher when it is not one. Bun's
 * string matchers reject non-strings rather than coercing them.
 *
 * @throws {AssertionError} when `actual` is not a string.
 */
const asString = (ctx: MatcherContext, name: string): string => {
	if (typeof ctx.actual !== "string") {
		ctx.fail(
			name,
			ctx.actual,
			"<string>",
			`expected a string, got ${ctx.fmt(ctx.actual)}`,
		);
	}
	return ctx.actual;
};

/**
 * Reads `actual` as a number, failing the matcher when it is not one.
 *
 * @throws {AssertionError} when `actual` is not a number.
 */
const asNumber = (ctx: MatcherContext, name: string): number => {
	if (typeof ctx.actual !== "number") {
		ctx.fail(
			name,
			ctx.actual,
			"<number>",
			`expected a number, got ${ctx.fmt(ctx.actual)}`,
		);
	}
	return ctx.actual;
};

/**
 * Type, number, and string predicates. Every matcher here is a pure function
 * of the received value — no equality core, no harness state.
 */
export const valueMatchers = (ctx: MatcherContext) => ({
	toBeUndefined: predicate(
		ctx,
		"toBeUndefined",
		"undefined",
		(v) => v === undefined,
	),
	toBeDefined: predicate(ctx, "toBeDefined", "defined", (v) => v !== undefined),
	toBeNull: predicate(ctx, "toBeNull", "null", (v) => v === null),
	toBeNil: predicate(
		ctx,
		"toBeNil",
		"null or undefined",
		(v) => v === null || v === undefined,
	),
	toBeNaN: predicate(
		ctx,
		"toBeNaN",
		"NaN",
		(v) => typeof v === "number" && Number.isNaN(v),
	),
	toBeTruthy: predicate(ctx, "toBeTruthy", "truthy", (v) => Boolean(v)),
	toBeFalsy: predicate(ctx, "toBeFalsy", "falsy", (v) => !v),
	toBeTrue: predicate(ctx, "toBeTrue", "true", (v) => v === true),
	toBeFalse: predicate(ctx, "toBeFalse", "false", (v) => v === false),
	toBeBoolean: predicate(
		ctx,
		"toBeBoolean",
		"a boolean",
		(v) => typeof v === "boolean",
	),
	toBeString: predicate(
		ctx,
		"toBeString",
		"a string",
		(v) => typeof v === "string",
	),
	toBeNumber: predicate(
		ctx,
		"toBeNumber",
		"a number",
		(v) => typeof v === "number",
	),
	toBeSymbol: predicate(
		ctx,
		"toBeSymbol",
		"a symbol",
		(v) => typeof v === "symbol",
	),
	toBeFunction: predicate(
		ctx,
		"toBeFunction",
		"a function",
		(v) => typeof v === "function",
	),
	toBeObject: predicate(
		ctx,
		"toBeObject",
		"an object",
		(v) => typeof v === "object" && v !== null,
	),
	toBeArray: predicate(ctx, "toBeArray", "an array", (v) => Array.isArray(v)),
	toBeDate: predicate(ctx, "toBeDate", "a Date", (v) => v instanceof Date),
	toBeValidDate: predicate(
		ctx,
		"toBeValidDate",
		"a valid Date",
		(v) => v instanceof Date && !Number.isNaN(v.getTime()),
	),
	toBeInteger: predicate(
		ctx,
		"toBeInteger",
		"an integer",
		(v) => typeof v === "number" && Number.isInteger(v),
	),
	toBeFinite: predicate(
		ctx,
		"toBeFinite",
		"finite",
		(v) => typeof v === "number" && Number.isFinite(v),
	),
	toBePositive: predicate(
		ctx,
		"toBePositive",
		"positive",
		(v) => typeof v === "number" && v > 0,
	),
	toBeNegative: predicate(
		ctx,
		"toBeNegative",
		"negative",
		(v) => typeof v === "number" && v < 0,
	),
	toBeOdd: predicate(ctx, "toBeOdd", "odd", (v) => {
		if (typeof v === "bigint") return v % 2n !== 0n;
		return typeof v === "number" && Number.isInteger(v) && v % 2 !== 0;
	}),
	toBeEven: predicate(ctx, "toBeEven", "even", (v) => {
		if (typeof v === "bigint") return v % 2n === 0n;
		return typeof v === "number" && Number.isInteger(v) && v % 2 === 0;
	}),
	toBeEmpty: predicate(ctx, "toBeEmpty", "empty", isEmptyValue),
	toBeEmptyObject: predicate(
		ctx,
		"toBeEmptyObject",
		"an empty object",
		(v) =>
			typeof v === "object" &&
			v !== null &&
			!Array.isArray(v) &&
			Reflect.ownKeys(v as object).length === 0,
	),

	toBeTypeOf: (type: TypeOfName): void => {
		ctx.check(
			typeof ctx.actual === type,
			"toBeTypeOf",
			type,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be typeof ${type}, got ${typeof ctx.actual}`,
		);
	},

	toBeInstanceOf: (value: unknown): void => {
		const name = (value as { name?: string }).name ?? "<ctor>";
		const passed =
			typeof value === "function" &&
			ctx.actual instanceof (value as new (...a: never[]) => unknown);
		ctx.check(
			passed,
			"toBeInstanceOf",
			name,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be instance of ${name}`,
		);
	},

	toBeArrayOfSize: (size: number): void => {
		const actualSize = Array.isArray(ctx.actual) ? ctx.actual.length : -1;
		ctx.check(
			Array.isArray(ctx.actual) && ctx.actual.length === size,
			"toBeArrayOfSize",
			size,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be an array of size ${size}, got size ${actualSize}`,
		);
	},

	toBeGreaterThan: (expected: number | bigint): void => {
		ctx.check(
			(ctx.actual as number | bigint) > expected,
			"toBeGreaterThan",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be greater than ${ctx.fmt(expected)}`,
		);
	},
	toBeGreaterThanOrEqual: (expected: number | bigint): void => {
		ctx.check(
			(ctx.actual as number | bigint) >= expected,
			"toBeGreaterThanOrEqual",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be >= ${ctx.fmt(expected)}`,
		);
	},
	toBeLessThan: (expected: number | bigint): void => {
		ctx.check(
			(ctx.actual as number | bigint) < expected,
			"toBeLessThan",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be less than ${ctx.fmt(expected)}`,
		);
	},
	toBeLessThanOrEqual: (expected: number | bigint): void => {
		ctx.check(
			(ctx.actual as number | bigint) <= expected,
			"toBeLessThanOrEqual",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to be <= ${ctx.fmt(expected)}`,
		);
	},

	toBeWithin: (start: number, end: number): void => {
		const value = asNumber(ctx, "toBeWithin");
		ctx.check(
			value >= start && value < end,
			"toBeWithin",
			`[${start}, ${end})`,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to be within [${start}, ${end})`,
		);
	},

	toBeCloseTo: (
		expected: number,
		numDigits: number = DEFAULT_CLOSE_TO_DIGITS,
	): void => {
		const received = asNumber(ctx, "toBeCloseTo");
		// Jest semantics: `numDigits` is a number of decimal digits, not a
		// tolerance. The pair matches when the difference is below half a unit
		// in the last compared place. Infinities only match themselves.
		const finite = Number.isFinite(received) && Number.isFinite(expected);
		const difference = Math.abs(received - expected);
		const passed = finite
			? difference < 10 ** -numDigits / 2
			: received === expected;
		ctx.check(
			passed,
			"toBeCloseTo",
			expected,
			() =>
				`expected ${ctx.fmt(received)} ${ctx.not}to be close to ${ctx.fmt(expected)} ` +
				`(precision: ${numDigits} digits, difference: ${ctx.fmt(difference)})`,
		);
	},

	toMatch: (expected: string | RegExp): void => {
		const value = asString(ctx, "toMatch");
		const passed =
			expected instanceof RegExp
				? expected.test(value)
				: value.includes(expected);
		ctx.check(
			passed,
			"toMatch",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to match ${
					expected instanceof RegExp ? expected.toString() : ctx.fmt(expected)
				}`,
		);
	},

	toStartWith: (expected: string): void => {
		const value = asString(ctx, "toStartWith");
		ctx.check(
			value.startsWith(expected),
			"toStartWith",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to start with ${ctx.fmt(expected)}`,
		);
	},

	toEndWith: (expected: string): void => {
		const value = asString(ctx, "toEndWith");
		ctx.check(
			value.endsWith(expected),
			"toEndWith",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to end with ${ctx.fmt(expected)}`,
		);
	},

	toInclude: (expected: string): void => {
		const value = asString(ctx, "toInclude");
		ctx.check(
			value.includes(expected),
			"toInclude",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to include ${ctx.fmt(expected)}`,
		);
	},

	/** Counts non-overlapping occurrences, and requires exactly `times`. */
	toIncludeRepeated: (expected: string, times: number): void => {
		const value = asString(ctx, "toIncludeRepeated");
		const count = countOccurrences(value, expected);
		ctx.check(
			count === times,
			"toIncludeRepeated",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to include ${ctx.fmt(expected)} ${times} times, got ${count}`,
		);
	},

	toEqualIgnoringWhitespace: (expected: string): void => {
		const value = asString(ctx, "toEqualIgnoringWhitespace");
		ctx.check(
			stripWhitespace(value) === stripWhitespace(expected),
			"toEqualIgnoringWhitespace",
			expected,
			() =>
				`expected ${ctx.fmt(value)} ${ctx.not}to equal ${ctx.fmt(expected)} ignoring whitespace`,
		);
	},
});
