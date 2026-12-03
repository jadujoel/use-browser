import { buildHtmlPage } from "./build";
import {
	forwardingConsoleHandler,
	isConsoleForwardingEnabled,
} from "./console-forward";
import { ControlServer } from "./control-server";
import { getSharedDriver, type WebViewDriver } from "./driver";
import { type BrowserLoadError, probeLoadError } from "./load-error";
import { captureScreenshot } from "./screenshot";
import {
	isSnapshotUpdateRun,
	readSnapshots,
	writeSnapshots,
} from "./snapshot-file";
import {
	mapSerializedError,
	type StackMapping,
	stackMappingOf,
} from "./stack-mapping";
import type { TestResult, TestResultWithMeta } from "./types";
import type { BrowserView } from "./view";

export interface RunUserFileOptions {
	readonly userFile: string;
	/**
	 * Where to write screenshots. Defaults to `./test-results` under the
	 * current working directory.
	 */
	readonly screenshotsDir?: string;
	/**
	 * Override the shared driver — primarily for tests that want isolation.
	 */
	readonly driver?: WebViewDriver;
}

export interface RunResult {
	readonly results: readonly TestResultWithMeta[];
	readonly screenshotPath?: string;
}

const isSnapshotRecord = (v: unknown): v is Record<string, string> =>
	typeof v === "object" &&
	v !== null &&
	Object.values(v as Record<string, unknown>).every(
		(entry) => typeof entry === "string",
	);

/**
 * Copies the snapshots the page recorded back into `__snapshots__/*.snap`.
 * Best-effort: a snapshot that cannot be written must not mask a test result.
 */
const persistSnapshots = async (
	lease: { view: BrowserView },
	userFile: string,
): Promise<void> => {
	try {
		const raw = await lease.view.evaluate(
			"window.__btrRecordedSnapshots ?? null",
		);
		if (!isSnapshotRecord(raw)) return;
		await writeSnapshots(userFile, raw);
	} catch {
		// Snapshot persistence is best-effort.
	}
};

const errorFromBrowserLoad = (
	userFile: string,
	e: BrowserLoadError,
	mapping: StackMapping | undefined,
): Error => {
	const label = e.name !== undefined && e.name !== "Error" ? `${e.name}: ` : "";
	const err = new Error(
		`"use browser" file failed during module evaluation\n` +
			`  file: ${userFile}\n` +
			`  cause: ${label}${e.message}\n` +
			"  hint: this happens when top-level code in your test file throws " +
			"before any test() / describe() runs (e.g. a SyntaxError, a ReferenceError, " +
			"or a thrown setup expression). Move the failing code inside a test() block " +
			"or fix the underlying error.",
	);
	if (e.stack !== undefined) {
		const mapped = mapSerializedError(
			{ name: e.name ?? "Error", message: e.message, stack: e.stack },
			mapping,
		);
		err.stack = mapped.stack ?? e.stack;
	}
	return err;
};

/**
 * Bundle a user file, lease a pooled WebView, run the bundled tests inside it,
 * and return the per-test results. On any failure also writes a screenshot of
 * the final page state and surfaces its path back to the caller — the caller
 * is responsible for attaching the path to the matching test's error message.
 *
 * The failure screenshot is one per file — the final DOM state after all tests,
 * because the host drives the whole file with a single `evaluate()`. A test that
 * wants the DOM at an exact moment calls `screenshot()` itself, which the
 * control channel answers while that `evaluate()` is still in flight.
 *
 * @throws {Error} if the bundle build fails, the WebView cannot navigate, or
 *   the user file threw at module-evaluation time before registering tests.
 */
export const runUserFileWithDriver = async (
	options: RunUserFileOptions,
): Promise<RunResult> => {
	const update = isSnapshotUpdateRun();
	// The page HTML carries the control URL, so the server starts first. It
	// holds no browser resources until `attach`, so an early throw costs
	// nothing but the `stop()` in the outer `finally`.
	const control = ControlServer.start({
		userFile: options.userFile,
		...(options.screenshotsDir === undefined
			? {}
			: { dir: options.screenshotsDir }),
	});
	try {
		const page = await buildHtmlPage({
			userFile: options.userFile,
			snapshots: { saved: await readSnapshots(options.userFile), update },
			controlUrl: control.url,
		});
		const mapping = stackMappingOf(page);
		const driver = options.driver ?? getSharedDriver();
		const lease = await driver.acquire();
		control.attach(lease.view);

		try {
			if (isConsoleForwardingEnabled()) {
				lease.setConsoleHandler(forwardingConsoleHandler);
			}
			control.setPage(page.html);
			await lease.view.navigate(control.pageUrl);

			// __btrRun is installed synchronously at the top of the runtime entry,
			// so it should always be present after navigation succeeds. If it isn't,
			// the bundled module itself failed to evaluate (e.g. a SyntaxError in
			// the user file that survived bundling, or a missing import). Surface
			// a clear message instead of letting evaluate() throw "is not a function".
			const hasRunner = (await lease.view.evaluate(
				"typeof window.__btrRun === 'function'",
			)) as boolean;
			if (!hasRunner) {
				const loadError = await probeLoadError(lease.view);
				if (loadError !== undefined) {
					throw errorFromBrowserLoad(options.userFile, loadError, mapping);
				}
				throw new Error(
					`"use browser" file did not initialise the in-browser test harness\n` +
						`  file: ${options.userFile}\n` +
						"  cause: window.__btrRun was never installed by the bundled module.\n" +
						"  hint: the bundled module likely failed to evaluate. Browser-side " +
						"console output is forwarded to this terminal — check it for the " +
						"underlying error.",
				);
			}

			let results: readonly TestResult[];
			try {
				results = (await lease.view.evaluate(
					"window.__btrRun()",
				)) as readonly TestResult[];
			} catch (runErr) {
				// __btrRun() rejects when the user file threw at module-eval time.
				// Prefer the structured payload the runtime entry stashed on
				// window.__btrLoadError — it preserves the original name/stack.
				const loadError = await probeLoadError(lease.view);
				if (loadError !== undefined) {
					throw errorFromBrowserLoad(options.userFile, loadError, mapping);
				}
				throw runErr;
			}

			await persistSnapshots(lease, options.userFile);

			const failureCount = results.reduce((n, r) => (r.ok ? n : n + 1), 0);
			const screenshotPath =
				failureCount === 0
					? undefined
					: await captureScreenshot({
							view: lease.view,
							userFile: options.userFile,
							...(options.screenshotsDir === undefined
								? {}
								: { dir: options.screenshotsDir }),
						});

			const augmented: TestResultWithMeta[] = results.map((r) => {
				if (r.ok) return r;
				const error =
					r.error === undefined
						? undefined
						: mapSerializedError(r.error, mapping);
				const mapped = error === undefined ? r : { ...r, error };
				return screenshotPath === undefined
					? mapped
					: { ...mapped, screenshotPath };
			});

			if (screenshotPath !== undefined) {
				return { results: augmented, screenshotPath };
			}
			return { results: augmented };
		} finally {
			try {
				await lease.view.navigate("about:blank");
			} catch {
				// View may be in a bad state — release anyway so the slot frees up.
			}
			lease.release();
		}
	} finally {
		control.stop();
	}
};
