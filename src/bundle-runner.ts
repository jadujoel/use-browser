import { buildHtmlPage, type SnapshotInjection } from "./build";
import type { TestResult } from "./types";
import { SENTINEL_PREFIX } from "./types";

export interface ConsoleLine {
	readonly type: string;
	readonly args: ReadonlyArray<unknown>;
}

export interface RunOptions {
	readonly userFile: string;
	/** Snapshots to inject, mirroring what the host runner reads from disk. */
	readonly snapshots?: SnapshotInjection;
}

export interface RunResult {
	readonly results: readonly TestResult[];
	readonly sentinelResults: readonly TestResult[];
	readonly consoleLines: readonly ConsoleLine[];
	/** Snapshots the page compared or created during the run. */
	readonly recordedSnapshots: Record<string, string>;
}

/**
 * Phase 2 / test-only entry point.
 *
 * `runUserFileWithDriver` (in `./runner.ts`) is the production code path used
 * by `wrap-source.ts` — it leases a pooled WebView, takes screenshots on
 * failure, and forwards console output. This function exists purely so the
 * Phase 2 e2e tests can assert that both reporting channels (the
 * `evaluate()` return value and the `__BTR__:` console sentinel) carry the
 * same results. Do not use it from production code.
 *
 * @throws {Error} If the build fails or the WebView cannot navigate.
 */
export const runUserFile = async (options: RunOptions): Promise<RunResult> => {
	const page = await buildHtmlPage(
		options.snapshots === undefined
			? { userFile: options.userFile }
			: { userFile: options.userFile, snapshots: options.snapshots },
	);
	const consoleLines: ConsoleLine[] = [];
	const sentinelResults: TestResult[] = [];

	await using view = new Bun.WebView({
		console: (type, ...args) => {
			consoleLines.push({ type, args });
			const first = args[0];
			if (
				type === "log" &&
				typeof first === "string" &&
				first.startsWith(SENTINEL_PREFIX)
			) {
				try {
					const decoded = JSON.parse(
						first.slice(SENTINEL_PREFIX.length),
					) as TestResult;
					sentinelResults.push(decoded);
				} catch {
					// ignore malformed sentinel
				}
			}
		},
	});

	const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(page.html)}`;
	await view.navigate(dataUrl);

	const results = (await view.evaluate("window.__btrRun()")) as TestResult[];
	const recordedSnapshots = ((await view.evaluate(
		"window.__btrRecordedSnapshots ?? {}",
	)) ?? {}) as Record<string, string>;
	return { results, sentinelResults, consoleLines, recordedSnapshots };
};
