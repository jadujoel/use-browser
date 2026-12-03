import type { ScriptOutcome } from "./browser/script-entry";
import { buildBundle, buildHtmlPage } from "./build";
import { CdpView } from "./cdp-view";
import {
	forwardingConsoleHandler,
	isConsoleForwardingEnabled,
} from "./console-forward";
import { ENV } from "./constants";
import { ControlServer } from "./control-server";
import { getSharedDriver, type WebViewDriver } from "./driver";
import { readTargetUrl, readTargetWaitMs, runExternalScript } from "./external";
import { launchVisibleChrome } from "./headful-chrome";
import { probeLoadError } from "./load-error";
import { captureScreenshot } from "./screenshot";
import type { SourceMap } from "./source-map";
import {
	externalMapping,
	mapSerializedError,
	stackMappingOf,
} from "./stack-mapping";
import type { SerializedError } from "./types";

export interface RunScriptOptions {
	/** Absolute path of the `"use browser"` script. */
	readonly userFile: string;
	/**
	 * Where to write a screenshot when the script fails. Defaults to
	 * `./test-results` under the current working directory.
	 */
	readonly screenshotsDir?: string;
	/** Override the shared driver — primarily for tests that want isolation. */
	readonly driver?: WebViewDriver;
	/**
	 * Give up after this many milliseconds. Defaults to the value of
	 * `BTR_RUN_TIMEOUT_MS`, and to no timeout when that is unset — a script
	 * that calls `keepAlive()` is allowed to run for as long as it wants.
	 */
	readonly timeoutMs?: number;
}

export interface ScriptRunResult {
	/** What the script asked the host process to exit with. */
	readonly exitCode: number;
}

/** A script that failed, with its stack already mapped back to source. */
export class ScriptRunError extends Error {
	private constructor(
		message: string,
		readonly serialized: SerializedError,
		readonly screenshotPath: string | undefined,
	) {
		super(message);
		this.name = serialized.name;
		if (serialized.stack !== undefined) this.stack = serialized.stack;
	}

	static from(options: {
		readonly error: SerializedError;
		readonly screenshotPath?: string;
	}): ScriptRunError {
		return new ScriptRunError(
			options.error.message,
			options.error,
			options.screenshotPath,
		);
	}
}

const parseTimeout = (raw: string | undefined): number | undefined => {
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isFinite(n) || n <= 0) return undefined;
	return Math.floor(n);
};

const resolveTimeout = (override: number | undefined): number | undefined => {
	if (override !== undefined && override > 0) return Math.floor(override);
	return parseTimeout(process.env[ENV.RUN_TIMEOUT_MS]);
};

const isScriptOutcome = (v: unknown): v is ScriptOutcome =>
	typeof v === "object" &&
	v !== null &&
	typeof (v as { ok?: unknown }).ok === "boolean";

/**
 * A timeout cannot cancel the `evaluate()` it raced — the WebView keeps running
 * the script until the driver closes it. So the message says what the caller
 * has to do about it.
 */
const timeoutError = (userFile: string, ms: number): Error =>
	new Error(
		`"use browser" script did not finish within ${ms}ms\n` +
			`  file: ${userFile}\n` +
			"  hint: a script that calls keepAlive() must call exit() to end the " +
			`run. Raise or remove the limit with ${ENV.RUN_TIMEOUT_MS}.`,
	);

const withTimeout = async <T>(
	work: Promise<T>,
	userFile: string,
	ms: number | undefined,
): Promise<T> => {
	if (ms === undefined) return await work;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expiry = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(timeoutError(userFile, ms)), ms);
	});
	// A rejected race leaves `work` pending forever. Swallow its eventual
	// settlement so it cannot surface as an unhandled rejection later.
	work.catch(() => undefined);
	try {
		return await Promise.race([work, expiry]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
};

const isEnabled = (raw: string | undefined): boolean =>
	raw !== undefined && raw !== "" && raw !== "0" && raw !== "false";

/**
 * Runs the script in a Chrome the user can see.
 *
 * The tab is opened in the browser, so the run happens on screen. Everything
 * else is the same as the headless path: the bundle is injected into the
 * target page, the host polls the shared state, and input events go through
 * the DevTools protocol, so the page receives trusted events.
 */
const runAgainstCdpTarget = async (
	options: RunScriptOptions,
	targetUrl: string,
	bundle: { readonly code: string; readonly sourceMap?: SourceMap },
	endpoint: string,
): Promise<ScriptRunResult> => {
	const view = await CdpView.open({
		endpoint,
		...(isConsoleForwardingEnabled()
			? { onConsole: forwardingConsoleHandler }
			: {}),
		closeTab: isEnabled(process.env[ENV.CDP_CLOSE_TAB]),
	});
	const timeoutMs = resolveTimeout(options.timeoutMs);
	try {
		await view.navigate(targetUrl);
		const waitMs = readTargetWaitMs();
		if (waitMs > 0) {
			await new Promise((resolve) => setTimeout(resolve, waitMs));
		}

		const result = await runExternalScript({
			view,
			userFile: options.userFile,
			code: bundle.code,
			...(options.screenshotsDir === undefined
				? {}
				: { screenshotsDir: options.screenshotsDir }),
			...(timeoutMs === undefined ? {} : { timeoutMs }),
		});
		if (result.error === undefined) {
			if (result.navigatedTo !== undefined) {
				console.log(
					`the target page navigated during the run — the script's context ended with it\n` +
						`  now at: ${result.navigatedTo}\n` +
						(result.screenshotPath === undefined
							? ""
							: `  screenshot: ${result.screenshotPath}`),
				);
			}
			return { exitCode: result.exitCode };
		}

		const screenshotPath = await captureScreenshot({
			view,
			userFile: options.userFile,
			...(options.screenshotsDir === undefined
				? {}
				: { dir: options.screenshotsDir }),
		});
		throw ScriptRunError.from({
			error: mapSerializedError(
				result.error,
				externalMapping(bundle.sourceMap),
			),
			...(screenshotPath === undefined ? {} : { screenshotPath }),
		});
	} finally {
		view.close();
	}
};

/**
 * Runs a `"use browser"` script against a real website.
 *
 * The bundle is injected into the target page instead of being served from the
 * loopback control page, so the script runs in the site's own origin. The host
 * polls the shared state for the outcome and for screenshot requests.
 *
 * The browser comes in two flavours. By default it is a headless
 * `Bun.WebView`. With `BTR_HEADFUL` the host starts a Chrome with a window on
 * screen and drives that; with `BTR_CDP_URL` it drives a Chrome that is
 * already running.
 */
const runAgainstTarget = async (
	options: RunScriptOptions,
	targetUrl: string,
): Promise<ScriptRunResult> => {
	const bundle = await buildBundle({
		userFile: options.userFile,
		mode: "script",
	});
	const endpoint = process.env[ENV.CDP_URL];
	if (endpoint !== undefined && endpoint !== "") {
		return await runAgainstCdpTarget(options, targetUrl, bundle, endpoint);
	}
	if (isEnabled(process.env[ENV.HEADFUL])) {
		const chrome = await launchVisibleChrome();
		try {
			return await runAgainstCdpTarget(
				options,
				targetUrl,
				bundle,
				chrome.endpoint,
			);
		} finally {
			if (!isEnabled(process.env[ENV.HEADFUL_KEEP])) chrome.stop();
		}
	}

	const driver = options.driver ?? getSharedDriver();
	const lease = await driver.acquire();
	const timeoutMs = resolveTimeout(options.timeoutMs);
	let abandoned = false;

	try {
		if (isConsoleForwardingEnabled()) {
			lease.setConsoleHandler(forwardingConsoleHandler);
		}
		await lease.view.navigate(targetUrl);
		const waitMs = readTargetWaitMs();
		if (waitMs > 0) {
			await new Promise((resolve) => setTimeout(resolve, waitMs));
		}

		const result = await runExternalScript({
			view: lease.view,
			userFile: options.userFile,
			code: bundle.code,
			...(options.screenshotsDir === undefined
				? {}
				: { screenshotsDir: options.screenshotsDir }),
			...(timeoutMs === undefined ? {} : { timeoutMs }),
		});
		if (result.error === undefined) {
			if (result.navigatedTo !== undefined) {
				console.log(
					`the target page navigated during the run — the script's context ended with it\n` +
						`  now at: ${result.navigatedTo}\n` +
						(result.screenshotPath === undefined
							? ""
							: `  screenshot: ${result.screenshotPath}`),
				);
			}
			return { exitCode: result.exitCode };
		}

		const screenshotPath = await captureScreenshot({
			view: lease.view,
			userFile: options.userFile,
			...(options.screenshotsDir === undefined
				? {}
				: { dir: options.screenshotsDir }),
		});
		throw ScriptRunError.from({
			// The bundle runs as its own module, so a browser frame line is
			// already a bundle line.
			error: mapSerializedError(
				result.error,
				externalMapping(bundle.sourceMap),
			),
			...(screenshotPath === undefined ? {} : { screenshotPath }),
		});
	} catch (err) {
		if (err instanceof ScriptRunError) throw err;
		// The evaluate() that drives the run may still be in flight, so this
		// view can neither be talked to nor handed to the next lease.
		abandoned = true;
		throw err;
	} finally {
		if (!abandoned) {
			try {
				await lease.view.navigate("about:blank");
			} catch {
				// View may be in a bad state — release anyway so the slot frees up.
			}
			lease.release();
		}
	}
};

/**
 * Bundle a `"use browser"` script, lease a WebView, evaluate the script inside
 * it, and return the exit code the script asked for.
 *
 * Unlike the test path this reports one outcome for the whole file: a script
 * has no tests to attribute failures to. Browser-side `console.*` output is
 * forwarded to the host while the script runs, and a failure also writes a
 * screenshot of the final page state.
 *
 * @throws {ScriptRunError} if the script threw, rejected, or let an error
 *   escape into the event loop after module evaluation.
 * @throws {Error} if the bundle build fails, the WebView cannot navigate, the
 *   page never installed its entry point, or the run timed out.
 */
export const runScriptWithDriver = async (
	options: RunScriptOptions,
): Promise<ScriptRunResult> => {
	const targetUrl = await readTargetUrl(options.userFile);
	if (targetUrl !== undefined) {
		return await runAgainstTarget(options, targetUrl);
	}

	// The page HTML carries the control URL, so the server starts first.
	const control = ControlServer.start({
		userFile: options.userFile,
		...(options.screenshotsDir === undefined
			? {}
			: { dir: options.screenshotsDir }),
	});
	const page = await buildHtmlPage({
		userFile: options.userFile,
		mode: "script",
		controlUrl: control.url,
	}).catch((err: unknown) => {
		control.stop();
		throw err;
	});
	const mapping = stackMappingOf(page);
	const driver = options.driver ?? getSharedDriver();
	const lease = await driver.acquire();
	control.attach(lease.view);
	let abandoned = false;

	try {
		if (isConsoleForwardingEnabled()) {
			lease.setConsoleHandler(forwardingConsoleHandler);
		}
		control.setPage(page.html);
		await lease.view.navigate(control.pageUrl);

		// __ubRunScript is installed synchronously at the top of the script entry,
		// so it is there whenever the bundled module evaluated at all. If it is
		// missing, the bundle itself failed — report that instead of letting
		// evaluate() throw "is not a function".
		const hasEntry = (await lease.view.evaluate(
			"typeof window.__ubRunScript === 'function'",
		)) as boolean;
		if (!hasEntry) {
			const loadError = await probeLoadError(lease.view);
			const cause =
				loadError === undefined
					? "window.__ubRunScript was never installed by the bundled module."
					: `${loadError.name ?? "Error"}: ${loadError.message}`;
			throw new Error(
				`"use browser" script did not initialise\n` +
					`  file: ${options.userFile}\n` +
					`  cause: ${cause}\n` +
					"  hint: the bundled module failed to evaluate. Browser-side " +
					"console output is forwarded to this terminal — check it for the " +
					"underlying error.",
			);
		}

		const timeoutMs = resolveTimeout(options.timeoutMs);
		let raw: unknown;
		try {
			raw = await withTimeout(
				lease.view.evaluate("window.__ubRunScript()"),
				options.userFile,
				timeoutMs,
			);
		} catch (err) {
			// The evaluate() is still in flight, so this view can neither be
			// talked to nor handed to the next lease. Leave it out of the pool
			// and let the caller close the driver to tear it down.
			abandoned = true;
			throw err;
		}
		if (!isScriptOutcome(raw)) {
			throw new Error(
				`"use browser" script returned an unexpected outcome shape\n` +
					`  file: ${options.userFile}`,
			);
		}
		if (raw.ok) return { exitCode: raw.exitCode };

		const screenshotPath = await captureScreenshot({
			view: lease.view,
			userFile: options.userFile,
			...(options.screenshotsDir === undefined
				? {}
				: { dir: options.screenshotsDir }),
		});
		throw ScriptRunError.from({
			error: mapSerializedError(raw.error, mapping),
			...(screenshotPath === undefined ? {} : { screenshotPath }),
		});
	} finally {
		if (!abandoned) {
			try {
				await lease.view.navigate("about:blank");
			} catch {
				// View may be in a bad state — release anyway so the slot frees up.
			}
			lease.release();
		}
		// Last, so the page keeps its document and channel until it is gone. An
		// abandoned view still loses the channel: its run is over either way.
		control.stop();
	}
};
