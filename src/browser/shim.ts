import type { Describe, Test, TestOptions } from "bun:test";
import { formatEachName, rowArguments } from "./each";
import { fakeTimers } from "./fake-timers";
import {
	type AddTestOptions,
	addTestFinishedCallback,
	type HookFn,
	harness,
	type RunMode,
	setDefaultTimeout as setHarnessDefaultTimeout,
	type TestFn,
} from "./harness";
import {
	clearAllMocks,
	mock as createMockFn,
	mockModule,
	resetAllMocks,
	restoreAllMocks,
	spyOn as spyOnImpl,
} from "./mock";

export { expect } from "./expect";

/** Registration flags carried by `test.skip`, `describe.only`, and friends. */
interface DeclarationConfig {
	readonly mode: RunMode;
	readonly only: boolean;
	/** Rows supplied by `.each(table)`. Undefined for a plain declaration. */
	readonly table?: readonly unknown[];
}

const toAddOptions = (
	config: DeclarationConfig,
	options: number | TestOptions | undefined,
	args: readonly unknown[],
): AddTestOptions => {
	const base: AddTestOptions = { mode: config.mode, only: config.only, args };
	if (typeof options === "number") return { ...base, timeoutMs: options };
	if (options === undefined) return base;
	return {
		...base,
		...(options.timeout === undefined ? {} : { timeoutMs: options.timeout }),
		...(options.retry === undefined ? {} : { retry: options.retry }),
		...(options.repeats === undefined ? {} : { repeats: options.repeats }),
	};
};

type TestApi = Test<readonly unknown[]>;
type DescribeApi = Describe<readonly unknown[]>;

const buildTest = (config: DeclarationConfig): TestApi => {
	const declare = (
		label: string,
		fn: TestFn,
		options?: number | TestOptions,
	): void => {
		if (config.table === undefined) {
			harness.addTest(label, fn, toAddOptions(config, options, []));
			return;
		}
		let index = 0;
		for (const row of config.table) {
			const args = rowArguments(row);
			harness.addTest(
				formatEachName(label, row, index),
				fn,
				toAddOptions(config, options, args),
			);
			index += 1;
		}
	};

	const withMode = (mode: RunMode): TestApi => buildTest({ ...config, mode });

	const api = declare as unknown as Record<string, unknown>;
	// Getters, not eager values: each modifier builds another test API, and
	// building them eagerly would recurse forever.
	Object.defineProperties(api, {
		only: { get: () => buildTest({ ...config, only: true }) },
		skip: { get: () => withMode("skip") },
		todo: { get: () => withMode("todo") },
		failing: { get: () => withMode("failing") },
		// The page runs one test at a time, so both markers are declarations of
		// intent rather than schedulers.
		concurrent: { get: () => buildTest(config) },
		serial: { get: () => buildTest(config) },
	});
	api.if = (condition: boolean): TestApi =>
		condition ? buildTest(config) : withMode("skip");
	api.skipIf = (condition: boolean): TestApi =>
		condition ? withMode("skip") : buildTest(config);
	api.todoIf = (condition: boolean): TestApi =>
		condition ? withMode("todo") : buildTest(config);
	api.failingIf = (condition: boolean): TestApi =>
		condition ? withMode("failing") : buildTest(config);
	api.concurrentIf = (): TestApi => buildTest(config);
	api.serialIf = (): TestApi => buildTest(config);
	api.each = (table: readonly unknown[]): TestApi =>
		buildTest({ ...config, table });
	return api as unknown as TestApi;
};

const buildDescribe = (config: DeclarationConfig): DescribeApi => {
	const declare = (
		labelOrFn: string | (() => void),
		maybeFn?: (...args: unknown[]) => void,
	): void => {
		const label = typeof labelOrFn === "string" ? labelOrFn : "";
		const fn =
			typeof labelOrFn === "function"
				? (labelOrFn as (...args: unknown[]) => void)
				: (maybeFn ?? ((): void => undefined));
		if (config.table === undefined) {
			harness.startSuite(label, () => fn(), {
				mode: config.mode,
				only: config.only,
			});
			return;
		}
		let index = 0;
		for (const row of config.table) {
			const args = rowArguments(row);
			harness.startSuite(formatEachName(label, row, index), () => fn(...args), {
				mode: config.mode,
				only: config.only,
			});
			index += 1;
		}
	};

	const withMode = (mode: RunMode): DescribeApi =>
		buildDescribe({ ...config, mode });

	const api = declare as unknown as Record<string, unknown>;
	Object.defineProperties(api, {
		only: { get: () => buildDescribe({ ...config, only: true }) },
		skip: { get: () => withMode("skip") },
		todo: { get: () => withMode("todo") },
		concurrent: { get: () => buildDescribe(config) },
		serial: { get: () => buildDescribe(config) },
	});
	api.if = (condition: boolean): DescribeApi =>
		condition ? buildDescribe(config) : withMode("skip");
	api.skipIf = (condition: boolean): DescribeApi =>
		condition ? withMode("skip") : buildDescribe(config);
	api.todoIf = (condition: boolean): DescribeApi =>
		condition ? withMode("todo") : buildDescribe(config);
	api.each = (table: readonly unknown[]): DescribeApi =>
		buildDescribe({ ...config, table });
	return api as unknown as DescribeApi;
};

export const test: Test<[]> = buildTest({
	mode: "run",
	only: false,
}) as unknown as Test<[]>;

export const it: Test<[]> = test;

export const xtest: Test<[]> = buildTest({
	mode: "skip",
	only: false,
}) as unknown as Test<[]>;

export const xit: Test<[]> = xtest;

export const describe: Describe<[]> = buildDescribe({
	mode: "run",
	only: false,
}) as unknown as Describe<[]>;

export const xdescribe: Describe<[]> = buildDescribe({
	mode: "skip",
	only: false,
}) as unknown as Describe<[]>;

export const beforeAll = (fn: HookFn): void => {
	harness.addBeforeAll(fn);
};

export const afterAll = (fn: HookFn): void => {
	harness.addAfterAll(fn);
};

export const beforeEach = (fn: HookFn): void => {
	harness.addBeforeEach(fn);
};

export const afterEach = (fn: HookFn): void => {
	harness.addAfterEach(fn);
};

/** Registers a teardown callback for the test that is running right now. */
export const onTestFinished = (fn: HookFn): void => {
	addTestFinishedCallback(fn);
};

export const setDefaultTimeout = (milliseconds: number): void => {
	setHarnessDefaultTimeout(milliseconds);
};

export const setSystemTime = (now?: Date | number): void => {
	fakeTimers.setSystemTime(now);
};

export const spyOn: typeof import("bun:test").spyOn = ((
	object: object,
	method: PropertyKey,
) => spyOnImpl(object, method)) as unknown as typeof import("bun:test").spyOn;

export const mock: typeof import("bun:test").mock = Object.assign(
	createMockFn,
	{
		module: (id: string): void => mockModule(id),
		restore: (): void => {
			restoreAllMocks();
		},
		clearAllMocks: (): void => {
			clearAllMocks();
		},
	},
) as unknown as typeof import("bun:test").mock;

/**
 * `jest` and `vi` are the same object in Bun, and so they are here. Timer
 * control delegates to the page-level fake clock in `fake-timers.ts`.
 */
const timerApi = {
	useFakeTimers: (options?: { now?: number | Date }) => {
		fakeTimers.install(options ?? {});
		return timerApi;
	},
	useRealTimers: () => {
		fakeTimers.uninstall();
		return timerApi;
	},
	advanceTimersByTime: (milliseconds: number) => {
		fakeTimers.advanceByTime(milliseconds);
		return timerApi;
	},
	advanceTimersToNextTimer: () => {
		fakeTimers.advanceToNextTimer();
		return timerApi;
	},
	runAllTimers: () => {
		fakeTimers.runAll();
		return timerApi;
	},
	runOnlyPendingTimers: () => {
		fakeTimers.runPending();
		return timerApi;
	},
	clearAllTimers: (): void => {
		fakeTimers.clearAll();
	},
	getTimerCount: (): number => fakeTimers.count(),
	isFakeTimers: (): boolean => fakeTimers.isActive(),
	now: (): number => fakeTimers.now(),
	setSystemTime: (now?: number | Date): void => {
		fakeTimers.setSystemTime(now);
	},
	setTimeout: (milliseconds: number): void => {
		setHarnessDefaultTimeout(milliseconds);
	},
	fn: createMockFn,
	spyOn: spyOnImpl,
	mock: createMockFn,
	clearAllMocks: (): void => {
		clearAllMocks();
	},
	resetAllMocks: (): void => {
		resetAllMocks();
	},
	restoreAllMocks: (): void => {
		restoreAllMocks();
	},
	restoreAllMocksAndTimers: (): void => {
		restoreAllMocks();
		fakeTimers.reset();
	},
};

export const jest: typeof import("bun:test").jest =
	timerApi as unknown as typeof import("bun:test").jest;

export const vi: typeof import("bun:test").vi =
	timerApi as unknown as typeof import("bun:test").vi;

/**
 * `expectTypeOf` assertions are checked by `tsc`, never at run time. The
 * runtime value is a self-returning stub so a test that calls it keeps
 * running, exactly like Bun's own no-op.
 */
const typeAssertionStub: unknown = new Proxy(() => typeAssertionStub, {
	get: (): unknown => typeAssertionStub,
	apply: (): unknown => typeAssertionStub,
});

export const expectTypeOf: typeof import("bun:test").expectTypeOf =
	typeAssertionStub as typeof import("bun:test").expectTypeOf;
