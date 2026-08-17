import { equals } from "../deep-equal";
import { isMockFunction, type MockState } from "../mock";
import type { MatcherContext } from "./context";

/**
 * Reads the call record of the received value.
 *
 * @throws {AssertionError} when the received value is not a mock or spy.
 */
const mockStateOf = (ctx: MatcherContext, name: string): MockState => {
	if (!isMockFunction(ctx.actual)) {
		ctx.fail(
			name,
			ctx.actual,
			"<mock function>",
			`expected a mock function, got ${ctx.fmt(ctx.actual)}. Create one with mock() or spyOn().`,
		);
	}
	return ctx.actual.mock;
};

const returnValues = (state: MockState): unknown[] =>
	state.results.filter((r) => r.type === "return").map((r) => r.value);

const sameArgs = (actual: unknown[], expected: unknown[]): boolean =>
	equals(actual, expected, "loose");

const formatCalls = (ctx: MatcherContext, state: MockState): string =>
	state.calls.length === 0
		? "no calls"
		: state.calls.map((c) => ctx.fmt(c)).join(", ");

/**
 * Call and return matchers for values created by `mock()` or `spyOn()`.
 */
export const mockMatchers = (ctx: MatcherContext) => {
	const toHaveBeenCalled = (): void => {
		const state = mockStateOf(ctx, "toHaveBeenCalled");
		ctx.check(
			state.calls.length > 0,
			"toHaveBeenCalled",
			"<called>",
			() =>
				`expected mock ${ctx.not}to have been called, it was called ${state.calls.length} times`,
		);
	};

	const toHaveBeenCalledTimes = (expected: number): void => {
		const state = mockStateOf(ctx, "toHaveBeenCalledTimes");
		ctx.check(
			state.calls.length === expected,
			"toHaveBeenCalledTimes",
			expected,
			() =>
				`expected mock ${ctx.not}to have been called ${expected} times, it was called ${state.calls.length} times`,
		);
	};

	const toHaveBeenCalledWith = (...expected: unknown[]): void => {
		const state = mockStateOf(ctx, "toHaveBeenCalledWith");
		ctx.check(
			state.calls.some((call) => sameArgs(call, expected)),
			"toHaveBeenCalledWith",
			expected,
			() =>
				`expected mock ${ctx.not}to have been called with ${ctx.fmt(expected)}, calls: ${formatCalls(ctx, state)}`,
		);
	};

	const toHaveBeenLastCalledWith = (...expected: unknown[]): void => {
		const state = mockStateOf(ctx, "toHaveBeenLastCalledWith");
		const last = state.calls[state.calls.length - 1];
		ctx.check(
			last !== undefined && sameArgs(last, expected),
			"toHaveBeenLastCalledWith",
			expected,
			() =>
				`expected last call ${ctx.not}to be ${ctx.fmt(expected)}, got ${ctx.fmt(last)}`,
		);
	};

	const toHaveBeenNthCalledWith = (n: number, ...expected: unknown[]): void => {
		const state = mockStateOf(ctx, "toHaveBeenNthCalledWith");
		const call = state.calls[n - 1];
		ctx.check(
			call !== undefined && sameArgs(call, expected),
			"toHaveBeenNthCalledWith",
			expected,
			() =>
				`expected call ${n} ${ctx.not}to be ${ctx.fmt(expected)}, got ${ctx.fmt(call)}`,
		);
	};

	const toHaveReturned = (): void => {
		const state = mockStateOf(ctx, "toHaveReturned");
		ctx.check(
			returnValues(state).length > 0,
			"toHaveReturned",
			"<returned>",
			() => `expected mock ${ctx.not}to have returned without throwing`,
		);
	};

	const toHaveReturnedTimes = (times: number): void => {
		const state = mockStateOf(ctx, "toHaveReturnedTimes");
		const count = returnValues(state).length;
		ctx.check(
			count === times,
			"toHaveReturnedTimes",
			times,
			() =>
				`expected mock ${ctx.not}to have returned ${times} times, it returned ${count} times`,
		);
	};

	const toHaveReturnedWith = (expected: unknown): void => {
		const state = mockStateOf(ctx, "toHaveReturnedWith");
		ctx.check(
			returnValues(state).some((v) => equals(v, expected, "loose")),
			"toHaveReturnedWith",
			expected,
			() =>
				`expected mock ${ctx.not}to have returned ${ctx.fmt(expected)}, returns: ${ctx.fmt(returnValues(state))}`,
		);
	};

	const toHaveLastReturnedWith = (expected: unknown): void => {
		const state = mockStateOf(ctx, "toHaveLastReturnedWith");
		const values = returnValues(state);
		const last = values[values.length - 1];
		ctx.check(
			values.length > 0 && equals(last, expected, "loose"),
			"toHaveLastReturnedWith",
			expected,
			() =>
				`expected last return ${ctx.not}to be ${ctx.fmt(expected)}, got ${ctx.fmt(last)}`,
		);
	};

	const toHaveNthReturnedWith = (n: number, expected: unknown): void => {
		const state = mockStateOf(ctx, "toHaveNthReturnedWith");
		const result = state.results[n - 1];
		const passed =
			result !== undefined &&
			result.type === "return" &&
			equals(result.value, expected, "loose");
		ctx.check(
			passed,
			"toHaveNthReturnedWith",
			expected,
			() =>
				`expected return ${n} ${ctx.not}to be ${ctx.fmt(expected)}, got ${ctx.fmt(result?.value)}`,
		);
	};

	return {
		toHaveBeenCalled,
		toBeCalled: toHaveBeenCalled,
		toHaveBeenCalledOnce: (): void => {
			const state = mockStateOf(ctx, "toHaveBeenCalledOnce");
			ctx.check(
				state.calls.length === 1,
				"toHaveBeenCalledOnce",
				1,
				() =>
					`expected mock ${ctx.not}to have been called once, it was called ${state.calls.length} times`,
			);
		},
		toHaveBeenCalledTimes,
		toBeCalledTimes: toHaveBeenCalledTimes,
		toHaveBeenCalledWith,
		toBeCalledWith: toHaveBeenCalledWith,
		toHaveBeenLastCalledWith,
		lastCalledWith: toHaveBeenLastCalledWith,
		toHaveBeenNthCalledWith,
		nthCalledWith: toHaveBeenNthCalledWith,
		toHaveReturned,
		toReturn: toHaveReturned,
		toHaveReturnedTimes,
		toHaveReturnedWith,
		toHaveLastReturnedWith,
		lastReturnedWith: toHaveLastReturnedWith,
		toHaveNthReturnedWith,
		nthReturnedWith: toHaveNthReturnedWith,
	};
};
