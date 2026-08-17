import { safeStringify } from "../safe-stringify";

/**
 * Thrown by every matcher. Carries the matcher name and the two compared
 * values so the host can rebuild a Bun-style diff from the serialized form.
 */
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

/** Which promise chain the assertion came through, if any. */
export type ChainKind = "resolves" | "rejects";

export interface MatcherContextOptions {
	readonly actual: unknown;
	readonly negated?: boolean;
	readonly label?: string;
	readonly chain?: ChainKind;
}

/**
 * Everything a matcher needs to report a failure. Matchers are plain functions
 * over this struct — no inheritance, no shared mutable state.
 */
export interface MatcherContext {
	readonly actual: unknown;
	readonly negated: boolean;
	readonly label: string | undefined;
	readonly chain: ChainKind | undefined;
	/** `"not "` when negated, `""` otherwise. Interpolated into messages. */
	readonly not: string;
	/** Value formatter used in every message. */
	readonly fmt: (value: unknown) => string;
	/** @throws {AssertionError} always. */
	fail(
		matcherName: string,
		actual: unknown,
		expected: unknown,
		message: string,
	): never;
	/** @throws {AssertionError} when the matcher does not hold. */
	check(
		passed: boolean,
		matcherName: string,
		expected: unknown,
		describe: () => string,
	): void;
}

const prefixOf = (
	label: string | undefined,
	chain: ChainKind | undefined,
): string => {
	const parts: string[] = [];
	if (label !== undefined) parts.push(label);
	if (chain !== undefined) parts.push(`.${chain}`);
	return parts.length === 0 ? "" : `${parts.join(" ")}: `;
};

export const createContext = (
	options: MatcherContextOptions,
): MatcherContext => {
	const negated = options.negated ?? false;
	const prefix = prefixOf(options.label, options.chain);

	const fail = (
		matcherName: string,
		actual: unknown,
		expected: unknown,
		message: string,
	): never => {
		throw new AssertionError(
			`${prefix}${message}`,
			matcherName,
			actual,
			expected,
		);
	};

	return {
		actual: options.actual,
		negated,
		label: options.label,
		chain: options.chain,
		not: negated ? "not " : "",
		fmt: safeStringify,
		fail,
		check: (passed, matcherName, expected, describe) => {
			const ok = negated ? !passed : passed;
			if (ok) return;
			fail(matcherName, options.actual, expected, describe());
		},
	};
};

/**
 * Number of matchers invoked since the last reset, plus what the current test
 * demanded through `expect.assertions` and `expect.hasAssertions`. The harness
 * resets this before each test and verifies it after the test body.
 */
let assertionCount = 0;
let expectedAssertions: number | undefined;
let requiresAssertions = false;

export const countAssertion = (): void => {
	assertionCount += 1;
};

export const getAssertionCount = (): number => assertionCount;

export const setExpectedAssertions = (count: number): void => {
	expectedAssertions = count;
};

export const setHasAssertions = (): void => {
	requiresAssertions = true;
};

export const resetAssertionState = (): void => {
	assertionCount = 0;
	expectedAssertions = undefined;
	requiresAssertions = false;
};

/**
 * @throws {AssertionError} when the test ran a different number of assertions
 *   than it declared.
 */
export const verifyAssertionState = (): void => {
	if (requiresAssertions && assertionCount === 0) {
		throw new AssertionError(
			"expected at least one assertion to be called but received none",
			"hasAssertions",
			0,
			">= 1",
		);
	}
	if (
		expectedAssertions !== undefined &&
		expectedAssertions !== assertionCount
	) {
		throw new AssertionError(
			`expected ${expectedAssertions} assertions, but ${assertionCount} were called`,
			"assertions",
			assertionCount,
			expectedAssertions,
		);
	}
};
