/**
 * Lifecycle of a `"use browser"` script run (the `bun <file>` path).
 *
 * A script has no tests to finish, so the run needs its own end signal. Two
 * shapes cover every script we have seen:
 *
 * 1. The script does its work during module evaluation, possibly with a
 *    top-level `await`. The run ends when the module settles. This is the
 *    default and needs no API.
 * 2. The script installs a timer, an event listener, or an audio graph that
 *    keeps working after the module settles. Such a script calls `keepAlive()`
 *    during module evaluation and `exit()` when it is done.
 *
 * An error that escapes after module evaluation — a throw inside a listener, a
 * rejected floating promise — ends the run through `fail()`, so a broken
 * long-lived script exits non-zero instead of hanging.
 */

export type ScriptMode = "test" | "script";

const NOT_SCRIPT_MODE_HINT =
	'is only available in a "use browser" script started with `bun <file>`. ' +
	"Inside a bun test file the run ends when the tests end.";

export class ScriptLifecycle {
	private held = false;
	private settled = false;
	private settle: (code: number) => void = () => undefined;
	private reject: (error: unknown) => void = () => undefined;
	private readonly completion: Promise<number>;

	private constructor(private mode: ScriptMode) {
		this.completion = new Promise<number>((resolve, reject) => {
			this.settle = resolve;
			this.reject = reject;
		});
		// A failure can be recorded before anything awaits `completion` — a
		// module-evaluation throw is exactly that case. The idle handler keeps
		// the engine from reporting it as an unhandled rejection; the real
		// await in `finish` still observes it.
		this.completion.catch(() => undefined);
	}

	/** Builds a lifecycle that rejects the script API until script mode starts. */
	static create = (): ScriptLifecycle => new ScriptLifecycle("test");

	/** Called by the script page entry. The test harness entry never calls it. */
	enableScriptMode = (): void => {
		this.mode = "script";
	};

	/**
	 * Keeps the run open after module evaluation settles. The run then ends at
	 * the first `exit()` or escaped error.
	 *
	 * @throws {Error} when called from a `bun test` browser test.
	 */
	keepAlive = (): void => {
		this.assertScriptMode("keepAlive()");
		this.held = true;
	};

	/**
	 * Ends the run. `code` becomes the exit code of the `bun <file>` process.
	 * Later calls are ignored — the first end signal wins.
	 *
	 * @throws {Error} when called from a `bun test` browser test.
	 */
	exit = (code = 0): void => {
		this.assertScriptMode("exit()");
		if (this.settled) return;
		this.settled = true;
		this.settle(code);
	};

	/** Ends the run with a failure. The first end signal wins. */
	fail = (error: unknown): void => {
		if (this.settled) return;
		this.settled = true;
		this.reject(error);
	};

	/**
	 * Resolves with the exit code once the script is done.
	 *
	 * @throws the value the script failed with, so the caller can serialize it.
	 */
	finish = async (moduleEvaluated: Promise<undefined>): Promise<number> => {
		await moduleEvaluated;
		if (this.settled) return await this.completion;
		if (!this.held) return 0;
		return await this.completion;
	};

	/**
	 * @throws {Error} when the page is running tests rather than a script.
	 */
	private assertScriptMode = (api: string): void => {
		if (this.mode === "script") return;
		throw new Error(`use-browser: ${api} ${NOT_SCRIPT_MODE_HINT}`);
	};
}

/**
 * One lifecycle per page bundle. `script-api.ts` and `script-entry.ts` land in
 * the same bundle, so they share this instance.
 */
export const scriptLifecycle = ScriptLifecycle.create();
