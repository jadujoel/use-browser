import type { TestResult, TestStatus } from "../types";
import { setCurrentTestName } from "./current-test";
import { resetAssertionState, verifyAssertionState } from "./expect/context";
import { nativeTimers } from "./fake-timers";
import { serializeError } from "./serialize-error";
import { UncaughtErrorBus } from "./uncaught";

export type DoneCallback = (err?: unknown) => void;
export type TestFn =
	| (() => void | Promise<void>)
	| ((done: DoneCallback) => void | Promise<void>);
export type HookFn =
	| (() => void | Promise<void>)
	| ((done: DoneCallback) => void | Promise<void>);

/** How a declaration was marked at registration time. */
export type RunMode = "run" | "skip" | "todo" | "failing";

/**
 * Run a test or hook function, supporting both Promise-style and `done`-callback
 * style. We pick the style based on the function's declared arity (matching
 * Bun/Jest/Mocha): if the function takes a parameter, it's done-style.
 *
 * If a done-style fn also returns a Promise, the Promise is observed only for
 * rejections (we still wait for `done()`).
 */
const runStep = (
	fn: TestFn | HookFn,
	args: readonly unknown[] = [],
): Promise<void> =>
	new Promise<void>((resolve, reject) => {
		let settled = false;
		const finish = (err?: unknown): void => {
			if (settled) return;
			settled = true;
			if (err === undefined || err === null) {
				resolve();
			} else if (err instanceof Error) {
				reject(err);
			} else {
				reject(new Error(String(err)));
			}
		};

		const callable = fn as (...a: unknown[]) => unknown;
		// `done` is only passed when the function declares more parameters than
		// the table row supplies, which is how `test.each` rows and `done` coexist.
		if (callable.length > args.length) {
			let result: unknown;
			try {
				result = callable(...args, finish);
			} catch (err) {
				finish(err);
				return;
			}
			if (result instanceof Promise) {
				// Observe rejections only — done() is the source of truth for completion.
				(result as Promise<unknown>).then(undefined, finish);
			}
			return;
		}

		try {
			const result = callable(...args);
			if (result instanceof Promise) {
				(result as Promise<unknown>).then(() => finish(), finish);
			} else {
				finish();
			}
		} catch (err) {
			finish(err);
		}
	});

interface SuiteOptions {
	readonly name: string;
	readonly parent?: Suite;
	readonly mode?: RunMode;
	readonly only?: boolean;
}

class Suite {
	readonly name: string;
	readonly parent: Suite | undefined;
	readonly mode: RunMode;
	readonly only: boolean;
	readonly beforeAllHooks: HookFn[] = [];
	readonly afterAllHooks: HookFn[] = [];
	readonly beforeEachHooks: HookFn[] = [];
	readonly afterEachHooks: HookFn[] = [];
	readonly children: Array<Suite | Test> = [];

	constructor(options: SuiteOptions) {
		this.name = options.name;
		this.parent = options.parent;
		this.mode = options.mode ?? "run";
		this.only = options.only ?? false;
	}
}

export interface AddTestOptions {
	readonly timeoutMs?: number;
	readonly mode?: RunMode;
	readonly only?: boolean;
	readonly retry?: number;
	readonly repeats?: number;
	readonly args?: readonly unknown[];
}

interface TestOptions extends AddTestOptions {
	readonly name: string;
	readonly fn: TestFn;
	readonly parent: Suite;
}

class Test {
	readonly name: string;
	readonly fn: TestFn;
	readonly parent: Suite;
	readonly timeoutMs: number | undefined;
	readonly mode: RunMode;
	readonly only: boolean;
	readonly retry: number;
	readonly repeats: number;
	readonly args: readonly unknown[];

	constructor(options: TestOptions) {
		this.name = options.name;
		this.fn = options.fn;
		this.parent = options.parent;
		this.timeoutMs = options.timeoutMs;
		this.mode = options.mode ?? "run";
		this.only = options.only ?? false;
		this.retry = options.retry ?? 0;
		this.repeats = options.repeats ?? 0;
		this.args = options.args ?? [];
	}
}

const isTest = (n: Suite | Test): n is Test => n instanceof Test;

const fullName = (test: Test): string => {
	const parts: string[] = [test.name];
	let suite: Suite | undefined = test.parent;
	while (suite !== undefined && suite.name !== "") {
		parts.unshift(suite.name);
		suite = suite.parent;
	}
	return parts.join(" > ");
};

const DEFAULT_TIMEOUT_MS = 5_000;

let defaultTimeoutMs = DEFAULT_TIMEOUT_MS;

/** `setDefaultTimeout(ms)` from the `bun:test` shim. */
export const setDefaultTimeout = (milliseconds: number): void => {
	defaultTimeoutMs = milliseconds;
};

const runWithTimeout = async (
	work: Promise<void>,
	timeoutMs: number,
): Promise<void> => {
	let timer: number | undefined;
	const timeout = new Promise<never>((_, reject) => {
		// Native timer: a test that installs fake timers must not be able to
		// stall its own timeout.
		timer = nativeTimers.setTimeout(
			() => reject(new Error(`timeout after ${timeoutMs}ms`)),
			timeoutMs,
		);
	});
	try {
		await Promise.race([work, timeout]);
	} finally {
		nativeTimers.clearTimeout(timer);
	}
};

const collectHooks = (
	suite: Suite,
	ancestors: readonly Suite[],
	kind: "beforeEach" | "afterEach",
): HookFn[] => {
	const chain: Suite[] = [...ancestors, suite];
	const hooks: HookFn[] = [];
	if (kind === "beforeEach") {
		for (const s of chain) hooks.push(...s.beforeEachHooks);
	} else {
		for (let i = chain.length - 1; i >= 0; i--) {
			const s = chain[i];
			if (s === undefined) continue;
			hooks.push(...s.afterEachHooks);
		}
	}
	return hooks;
};

/** Teardown callbacks registered by `onTestFinished` inside the running test. */
let finishedCallbacks: HookFn[] = [];

export const addTestFinishedCallback = (fn: HookFn): void => {
	finishedCallbacks.push(fn);
};

const skipResult = (test: Test, status: TestStatus): TestResult => ({
	name: fullName(test),
	ok: true,
	status,
	durationMs: 0,
});

export class Harness {
	private constructor(
		private readonly root: Suite = new Suite({ name: "" }),
		private current: Suite = root,
		private readonly uncaught: UncaughtErrorBus = UncaughtErrorBus.from(),
	) {}

	static create(): Harness {
		return new Harness();
	}

	startSuite(
		name: string,
		fn: () => void,
		options: { readonly mode?: RunMode; readonly only?: boolean } = {},
	): void {
		const suite = new Suite({
			name,
			parent: this.current,
			mode: options.mode ?? "run",
			only: options.only ?? false,
		});
		this.current.children.push(suite);
		const prev = this.current;
		this.current = suite;
		try {
			// A `describe.todo` body still registers, but nothing inside it runs.
			fn();
		} finally {
			this.current = prev;
		}
	}

	addTest(name: string, fn: TestFn, options: AddTestOptions = {}): void {
		this.current.children.push(
			new Test({ ...options, name, fn, parent: this.current }),
		);
	}

	addBeforeAll(fn: HookFn): void {
		this.current.beforeAllHooks.push(fn);
	}
	addAfterAll(fn: HookFn): void {
		this.current.afterAllHooks.push(fn);
	}
	addBeforeEach(fn: HookFn): void {
		this.current.beforeEachHooks.push(fn);
	}
	addAfterEach(fn: HookFn): void {
		this.current.afterEachHooks.push(fn);
	}

	async run(): Promise<TestResult[]> {
		const results: TestResult[] = [];
		const focused = this.hasOnly(this.root, false);
		await this.runSuite(this.root, [], results, {
			inherited: "run",
			focused,
			insideOnly: false,
		});
		return results;
	}

	/** True when any declaration in the tree is marked `.only`. */
	private hasOnly(suite: Suite, insideOnly: boolean): boolean {
		for (const child of suite.children) {
			const marked = insideOnly || child.only;
			if (child.only) return true;
			if (!isTest(child) && this.hasOnly(child, marked)) return true;
		}
		return false;
	}

	private async runSuite(
		suite: Suite,
		ancestors: readonly Suite[],
		results: TestResult[],
		context: {
			readonly inherited: RunMode;
			readonly focused: boolean;
			readonly insideOnly: boolean;
		},
	): Promise<void> {
		const suiteMode = suite.mode === "run" ? context.inherited : suite.mode;
		const insideOnly = context.insideOnly || suite.only;
		const suiteSkipped =
			suiteMode === "skip" ||
			suiteMode === "todo" ||
			(context.focused && !insideOnly && !this.containsOnly(suite));

		if (suiteSkipped) {
			this.reportSkipped(
				suite,
				suiteMode === "todo" ? "todo" : "skip",
				results,
			);
			return;
		}

		let beforeAllError: unknown;
		for (const hook of suite.beforeAllHooks) {
			try {
				await runStep(hook);
			} catch (err) {
				beforeAllError = err;
				break;
			}
		}

		for (const child of suite.children) {
			if (isTest(child)) {
				const mode = child.mode === "run" ? suiteMode : child.mode;
				if (mode === "skip" || mode === "todo") {
					results.push(skipResult(child, mode));
					continue;
				}
				if (context.focused && !insideOnly && !child.only) {
					results.push(skipResult(child, "skip"));
					continue;
				}
				if (beforeAllError !== undefined) {
					results.push({
						name: fullName(child),
						ok: false,
						status: "fail",
						durationMs: 0,
						error: serializeError(beforeAllError),
					});
					continue;
				}
				results.push(await this.runTest(child, ancestors, suite, mode));
			} else {
				if (beforeAllError !== undefined) {
					this.failAllDescendants(child, beforeAllError, results);
					continue;
				}
				await this.runSuite(child, [...ancestors, suite], results, {
					inherited: suiteMode,
					focused: context.focused,
					insideOnly,
				});
			}
		}

		for (const hook of suite.afterAllHooks) {
			try {
				await runStep(hook);
			} catch {
				/* swallowed: afterAll failures don't have an obvious test owner in v1 */
			}
		}
	}

	/** True when the subtree holds a `.only` declaration. */
	private containsOnly(suite: Suite): boolean {
		for (const child of suite.children) {
			if (child.only) return true;
			if (!isTest(child) && this.containsOnly(child)) return true;
		}
		return false;
	}

	private reportSkipped(
		suite: Suite,
		status: TestStatus,
		results: TestResult[],
	): void {
		for (const child of suite.children) {
			if (isTest(child)) {
				results.push(skipResult(child, status));
			} else {
				this.reportSkipped(child, status, results);
			}
		}
	}

	private async runTest(
		test: Test,
		ancestors: readonly Suite[],
		suite: Suite,
		mode: RunMode,
	): Promise<TestResult> {
		const attempts = Math.max(1, test.retry + 1);
		const started = performance.now();
		let error: unknown;

		for (let attempt = 0; attempt < attempts; attempt++) {
			error = await this.runAttempt(test, ancestors, suite);
			if (error === undefined) break;
		}

		const durationMs = performance.now() - started;
		const name = fullName(test);

		if (mode === "failing") {
			if (error === undefined) {
				return {
					name,
					ok: false,
					status: "fail",
					durationMs,
					error: serializeError(
						new Error("test marked as failing but it passed"),
					),
				};
			}
			return { name, ok: true, status: "pass", durationMs };
		}

		if (error === undefined) {
			return { name, ok: true, status: "pass", durationMs };
		}
		return {
			name,
			ok: false,
			status: "fail",
			durationMs,
			error: serializeError(error),
		};
	}

	/** Runs the hooks and the body once. Returns the failure, if any. */
	private async runAttempt(
		test: Test,
		ancestors: readonly Suite[],
		suite: Suite,
	): Promise<unknown> {
		const beforeEach = collectHooks(suite, ancestors, "beforeEach");
		const afterEach = collectHooks(suite, ancestors, "afterEach");
		const timeoutMs = test.timeoutMs ?? defaultTimeoutMs;
		const runs = Math.max(1, test.repeats);

		let error: unknown;
		// An error thrown from a timer, an event listener, or a floating promise
		// never reaches `runStep`. Race the test against the escaped error so the
		// test fails with that error instead of stalling until the timeout.
		const capture = this.uncaught.capture();
		finishedCallbacks = [];
		resetAssertionState();
		setCurrentTestName(fullName(test));
		try {
			try {
				for (const hook of beforeEach) await runStep(hook);
				for (let i = 0; i < runs; i++) {
					await runWithTimeout(
						Promise.race([runStep(test.fn, test.args), capture.escaped]),
						timeoutMs,
					);
				}
				verifyAssertionState();
			} catch (err) {
				error = err;
			}

			for (const hook of [...finishedCallbacks].reverse()) {
				try {
					await runStep(hook);
				} catch (err) {
					if (error === undefined) error = err;
				}
			}

			for (const hook of afterEach) {
				try {
					await runStep(hook);
				} catch (err) {
					if (error === undefined) error = err;
				}
			}
		} finally {
			capture.dispose();
			finishedCallbacks = [];
			setCurrentTestName(undefined);
		}
		return error;
	}

	private failAllDescendants(
		suite: Suite,
		err: unknown,
		results: TestResult[],
	): void {
		for (const child of suite.children) {
			if (isTest(child)) {
				results.push({
					name: fullName(child),
					ok: false,
					status: "fail",
					durationMs: 0,
					error: serializeError(err),
				});
			} else {
				this.failAllDescendants(child, err, results);
			}
		}
	}
}

export const harness: Harness = Harness.create();
