const RUNNER_PATH = new URL("./runner.ts", import.meta.url).pathname;
const REGISTER_PATH = new URL("./register.ts", import.meta.url).pathname;

export interface WrapAsHostTestOptions {
	/** Absolute path of the user's `"use browser"` test file. */
	readonly userFile: string;
	/** Source text of that file. Its line count sizes the throw table. */
	readonly source: string;
}

/**
 * One `throw` site per line of the user's file, laid out so that entry `i`
 * sits on line `i` of the generated wrapper.
 *
 * `bun test` reports the position of the host-side `throw` statement and
 * renders its code frame from the user's file at that line. It ignores both a
 * `stack` assigned to the error and any source map in the loaded contents, so
 * the line a failure reports is decided by which physical line the throw sits
 * on. Throwing through the entry that matches the browser-side failure makes
 * the reporter point at the line the user actually wrote.
 */
const throwTableLines = (lineCount: number): string[] => {
	const lines: string[] = [];
	for (let i = 0; i < lineCount; i++) {
		const open = i === 0 ? "const __btrThrowAt = [" : "";
		const end = i === lineCount - 1 ? "];" : ",";
		lines.push(`${open}(e) => { throw e; }${end}`);
	}
	return lines;
};

/**
 * Replacement source for a test file carrying the `"use browser"` directive.
 *
 * 1. Top-level `await` runs the bundled user file inside a pooled WebView and
 *    collects per-test results.
 * 2. We then register each child test as an individual host-side `bun:test`
 *    `test(...)` inside a `describe(<file>, ...)`. The body just rethrows the
 *    rehydrated error if the child failed, through the throw table so the
 *    reported line matches the browser-side failure.
 *
 * This makes the `bun test` reporter, `--bail`, JUnit output, and timing all
 * "just work" — each browser test shows up as its own line in the report.
 */
export const wrapAsHostTest = (options: WrapAsHostTestOptions): string => {
	const userFileLiteral = JSON.stringify(options.userFile);
	const runnerLiteral = JSON.stringify(RUNNER_PATH);
	const registerLiteral = JSON.stringify(REGISTER_PATH);
	const lineCount = options.source.split("\n").length;
	return [
		// Must stay first: the table's line numbers are its whole purpose.
		...throwTableLines(lineCount),
		`import { runUserFileWithDriver } from ${runnerLiteral};`,
		`import { registerBrowserTests } from ${registerLiteral};`,
		``,
		`const __btrOutcome = await (async () => {`,
		`  try {`,
		`    const out = await runUserFileWithDriver({ userFile: ${userFileLiteral} });`,
		`    return { ok: true, value: out };`,
		`  } catch (err) {`,
		`    return { ok: false, error: err instanceof Error ? err : new Error(String(err)) };`,
		`  }`,
		`})();`,
		``,
		`registerBrowserTests({`,
		`  userFile: ${userFileLiteral},`,
		`  throwAt: __btrThrowAt,`,
		`  outcome: __btrOutcome,`,
		`});`,
		``,
	].join("\n");
};
