/**
 * Running a `"use browser"` script against a real website.
 *
 * The default mode serves the bundle from a loopback control page. That keeps
 * the page same-origin with the host channel, but it also means the script can
 * only ever see its own document — no site, no network, no cookies.
 *
 * External mode inverts that. The host navigates the WebView to a real URL,
 * waits for the page to load, and injects the bundle into it as a module. The
 * script then runs inside the site's own origin: its DOM is the site's DOM, its
 * `fetch` reaches the internet, its cookies are the site's cookies.
 *
 * The host cannot call back into the page while the script runs — the WebView
 * allows one pending `evaluate()` and the script owns it. So the two sides
 * exchange state through `window.__ubExternal` instead: the page pushes a
 * screenshot request into it and polls for the answer, and the host drains the
 * requests between polls.
 */

import type { ExternalInputRequest } from "./browser/external-bridge";
import {
	DEFAULT_CONSOLE_DEPTH,
	ENV,
	GLOBAL_CONTROL_URL,
	GLOBAL_EXTERNAL_FLAG,
	GLOBAL_EXTERNAL_STATE,
} from "./constants";
import {
	captureScreenshot,
	type ScreenshotFormat,
	ScreenshotNamer,
	writeScreenshot,
} from "./screenshot";
import type { SerializedError } from "./types";
import type { BrowserView } from "./view";

/** `@use-browser-target <url>` — the URL a script wants to run against. */
const TARGET_DIRECTIVE = /@use-browser-target\s+(\S+)/;

/** How often the host checks the shared state while the script runs. */
const POLL_INTERVAL_MS = 40;

/** Extra wait after the page loads, for sites that render late. */
const parseWaitMs = (raw: string | undefined): number => {
	if (raw === undefined) return 0;
	const n = Number(raw);
	if (!Number.isFinite(n) || n < 0) return 0;
	return Math.floor(n);
};

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The URL a script should run against.
 *
 * `BTR_TARGET_URL` wins over the in-file directive, so a script that names its
 * target can still be pointed somewhere else for a one-off run.
 */
export const readTargetUrl = async (
	userFile: string,
): Promise<string | undefined> => {
	const fromEnv = process.env[ENV.TARGET_URL];
	if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
	try {
		const source = await Bun.file(userFile).text();
		const match = TARGET_DIRECTIVE.exec(source);
		return match?.[1];
	} catch {
		return undefined;
	}
};

/** Milliseconds to wait after the target page finished loading. */
export const readTargetWaitMs = (): number =>
	parseWaitMs(process.env[ENV.TARGET_WAIT_MS]);

/**
 * Prepares the live page for the bundle.
 *
 * It sets the globals the bundle reads (the external flag, the shared state,
 * the console depth) and installs an error trap, so a failure during the
 * bundle's evaluation can be reported instead of vanishing.
 *
 * This runs as its own evaluation, before the bundle, so the bundle's own
 * lines are not shifted by the setup.
 */
export const buildSetupExpression = (options: {
	readonly consoleDepth?: number;
}): string => {
	const depth = JSON.stringify(options.consoleDepth ?? DEFAULT_CONSOLE_DEPTH);
	const flag = JSON.stringify(GLOBAL_EXTERNAL_FLAG);
	const state = JSON.stringify(GLOBAL_EXTERNAL_STATE);
	const control = JSON.stringify(GLOBAL_CONTROL_URL);
	return `
(() => {
	const define = (key, value) => {
		try {
			Object.defineProperty(window, key, { value: value, writable: true, configurable: true });
		} catch (err) {
			window[key] = value;
		}
	};
	define(${flag}, true);
	define(${state}, { loaded: false, status: "running", exitCode: 0, screenshotRequests: [], screenshotResults: {}, inputRequests: [], inputResults: {} });
	define(${control}, "");
	define("__btrConsoleDepth", ${depth});
	define("__btrSnapshots", {});
	define("__btrSnapshotUpdate", false);
	window.__btrLoadError = undefined;
	window.addEventListener("error", function (e) {
		if (window.__btrLoadError !== undefined) return;
		var err = e && e.error;
		window.__btrLoadError = {
			message: (err && err.message) || e.message || String(e),
			stack: err && err.stack ? String(err.stack) : undefined,
			name: (err && err.name) || "Error",
		};
	});
	window.addEventListener("unhandledrejection", function (e) {
		if (window.__btrLoadError !== undefined) return;
		var reason = e && e.reason;
		window.__btrLoadError = {
			message: (reason && reason.message) || String(reason),
			stack: reason && reason.stack ? String(reason.stack) : undefined,
			name: (reason && reason.name) || "UnhandledRejection",
		};
	});
	return true;
})()
`;
};

/**
 * Injects the bundle as an inline `<script>`.
 *
 * A script element gives the code a source location, so a browser stack names
 * the page and the line, and the source map can turn those into the user's own
 * files. Code handed to `evaluate()` has no location at all — the stack reads
 * `fn@` with nothing after it — so this is the better way in.
 *
 * The page's own CSP can refuse an inline script. The host notices that the
 * bundle never loaded and falls back to `evaluate()`.
 */
export const buildScriptInjection = (code: string): string => `(() => {
	try {
		const script = document.createElement("script");
		script.textContent = ${JSON.stringify(code)};
		(document.head ?? document.documentElement).appendChild(script);
		return "script";
	} catch (err) {
		return "error: " + (err && err.message ? err.message : String(err));
	}
})()`;

/**
 * The bundle, wrapped so it can be handed to `evaluate()` as one expression.
 *
 * The bundle is self-contained — `Bun.build` inlines every import, so there is
 * nothing left to resolve and it can run as a plain function body.
 *
 * This is the fallback for a page whose CSP blocks an inline script. It
 * always runs, because `evaluate()` goes through the WebView's own script
 * bridge, which no page policy can reach. It costs the source locations: the
 * browser reports no line numbers for code it runs this way, so a stack from
 * this path cannot be mapped back to the user's files.
 *
 * The wrapper shares the bundle's first line, so the browser's frame lines stay
 * bundle lines and the source map still lines up.
 */
export const buildBundleExpression = (code: string): string =>
	`(function(){ ${code}\n})()`;

export interface ExternalStateView {
	readonly status: "running" | "done" | "failed";
	readonly exitCode: number;
	readonly error?: SerializedError;
	readonly screenshotRequests: Array<{
		readonly id: string;
		readonly name?: string;
		readonly testName?: string;
		readonly format?: ScreenshotFormat;
		readonly quality?: number;
	}>;
	readonly inputRequests: ExternalInputRequest[];
}

export interface ExternalRunOptions {
	readonly view: BrowserView;
	/** Absolute path of the `"use browser"` script. */
	readonly userFile: string;
	/** The bundled script, ready to be injected. */
	readonly code: string;
	/** Directory screenshots go into. Defaults to `./test-results`. */
	readonly screenshotsDir?: string;
	/** Give up after this many milliseconds. */
	readonly timeoutMs?: number;
}

export interface ExternalRunResult {
	readonly exitCode: number;
	readonly error?: SerializedError;
	/**
	 * Set when the page navigated during the run. The script's context went
	 * with the document, so the run ends there.
	 */
	readonly navigatedTo?: string;
	/** Screenshot of the page the run ended on. */
	readonly screenshotPath?: string;
}

/** How long the page's URL has to stay put before the bundle is injected. */
const SETTLE_MS = 700;

/** How long to wait for the page to settle at all. */
const SETTLE_TIMEOUT_MS = 20_000;

const currentHref = async (view: BrowserView): Promise<string> => {
	try {
		const href = await view.evaluate("location.href");
		return typeof href === "string" ? href : "";
	} catch {
		// The page is navigating; the next poll sees the new URL.
		return "";
	}
};

/**
 * Whether the bundle has run in the page.
 *
 * An inline script executes synchronously, so this is normally true right
 * away; the short wait covers a page that defers the insertion.
 */
const bundleLoaded = async (view: BrowserView): Promise<boolean> => {
	const deadline = Date.now() + 1000;
	while (Date.now() < deadline) {
		try {
			const loaded = await view.evaluate(
				`window.${GLOBAL_EXTERNAL_STATE} !== undefined && ` +
					`window.${GLOBAL_EXTERNAL_STATE}.loaded === true`,
			);
			if (loaded === true) return true;
		} catch {
			// The page may be navigating; try again.
		}
		await sleep(50);
	}
	return false;
};

/** Reads the shared state. Undefined when the document was replaced. */
const readState = async (
	view: BrowserView,
): Promise<ExternalStateView | undefined> => {
	try {
		const state = await view.evaluate(`window.${GLOBAL_EXTERNAL_STATE}`);
		return (state ?? undefined) as ExternalStateView | undefined;
	} catch {
		// The page is navigating; the next poll reads the new document.
		return undefined;
	}
};

/**
 * Waits until the page stops navigating.
 *
 * `navigate()` resolves on the first load event, but plenty of sites answer
 * that with a redirect stub — Baidu answers `https:` with a script that
 * replaces the URL with the `http:` one, which then redirects back. Injecting
 * into the stub would work, and then the real navigation would wipe the
 * injected state. So the run waits for the URL to hold still first.
 */
export const waitForStablePage = async (
	view: BrowserView,
	stableMs: number = SETTLE_MS,
	timeoutMs: number = SETTLE_TIMEOUT_MS,
): Promise<string> => {
	const deadline = Date.now() + timeoutMs;
	let last = "";
	let stableSince = Date.now();
	while (Date.now() < deadline) {
		const href = await currentHref(view);
		if (href !== last) {
			last = href;
			stableSince = Date.now();
		} else if (Date.now() - stableSince >= stableMs) {
			return href;
		}
		await sleep(100);
	}
	return last;
};

/**
 * Injects the bundle into the page and drives the run to completion.
 *
 * @throws {Error} if the bundle fails to evaluate, the state object never
 *   appears, or the run times out.
 */
export const runExternalScript = async (
	options: ExternalRunOptions,
): Promise<ExternalRunResult> => {
	const { view } = options;
	await waitForStablePage(view);
	await view.evaluate(buildSetupExpression({}));

	// The inline script is the better way in: it gives the code a source
	// location, so a stack can be mapped back to the user's own files. A page
	// whose CSP refuses inline scripts falls back to evaluate(), which always
	// works but reports no locations.
	const injection = await view.evaluate(buildScriptInjection(options.code));
	let loaded = await bundleLoaded(view);
	if (loaded !== true) {
		try {
			await view.evaluate(buildBundleExpression(options.code));
		} catch (err) {
			const loadError = (await view.evaluate(
				"window.__btrLoadError === undefined ? undefined : window.__btrLoadError",
			)) as { readonly name?: string; readonly message?: string } | undefined;
			const cause =
				loadError === undefined || loadError === null
					? err instanceof Error
						? err.message
						: String(err)
					: `${loadError.name ?? "Error"}: ${loadError.message}`;
			throw new Error(
				`"use browser" script did not initialise in the target page\n` +
					`  cause: ${cause}\n` +
					"  hint: browser-side console output is forwarded to this terminal.",
			);
		}
		loaded = await bundleLoaded(view);
	}
	if (loaded !== true) {
		throw new Error(
			`"use browser" script did not initialise in the target page\n` +
				`  cause: the bundle never ran (${injection})\n` +
				"  hint: browser-side console output is forwarded to this terminal.",
		);
	}

	const namer = ScreenshotNamer.from({
		userFile: options.userFile,
		...(options.screenshotsDir === undefined
			? {}
			: { dir: options.screenshotsDir }),
	});
	const handled = new Set<string>();
	const handledInputs = new Set<string>();
	const deadline =
		options.timeoutMs === undefined
			? undefined
			: Date.now() + options.timeoutMs;
	let lastHref = await currentHref(view);

	for (;;) {
		const state = (await readState(view)) as ExternalStateView | undefined;

		// The URL can change without the document changing: a single-page app
		// swaps the route and leaves the page — and the script — running. The
		// state object tells the two apart, because only a replaced document
		// takes it away.
		const href = await currentHref(view);
		if (href !== lastHref) {
			if (state === undefined) {
				// The document was replaced. A script that submits a form does
				// this on purpose; the run ends on the new page, and the host
				// captures it.
				await waitForStablePage(view);
				const screenshotPath = await captureScreenshot({
					view,
					userFile: options.userFile,
					...(options.screenshotsDir === undefined
						? {}
						: { dir: options.screenshotsDir }),
				});
				return {
					exitCode: 0,
					navigatedTo: href,
					...(screenshotPath === undefined ? {} : { screenshotPath }),
				};
			}
			// A route change. The script keeps running.
			lastHref = href;
		}

		if (state === undefined || state === null) {
			throw new Error(
				`"use browser" script did not initialise in the target page\n` +
					"  cause: the injected bundle created no state object.",
			);
		}

		for (const request of state.screenshotRequests ?? []) {
			if (handled.has(request.id)) continue;
			handled.add(request.id);
			const path = namer.next({
				...(request.name === undefined ? {} : { name: request.name }),
				...(request.testName === undefined
					? {}
					: { testName: request.testName }),
				...(request.format === undefined ? {} : { format: request.format }),
			});
			try {
				await writeScreenshot({
					view,
					path,
					...(request.format === undefined ? {} : { format: request.format }),
					...(request.quality === undefined
						? {}
						: { quality: request.quality }),
				});
				await writeResult(view, request.id, { path });
			} catch (err) {
				await writeResult(view, request.id, {
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		for (const request of state.inputRequests ?? []) {
			if (handledInputs.has(request.id)) continue;
			handledInputs.add(request.id);
			try {
				await sendInput(view, request);
				await writeInputResult(view, request.id, { ok: true });
			} catch (err) {
				await writeInputResult(view, request.id, {
					error: err instanceof Error ? err.message : String(err),
				});
			}
		}

		if (state.status !== "running") {
			if (state.status === "failed") {
				return {
					exitCode: state.exitCode === 0 ? 1 : state.exitCode,
					...(state.error === undefined ? {} : { error: state.error }),
				};
			}
			return { exitCode: state.exitCode };
		}

		if (deadline !== undefined && Date.now() > deadline) {
			throw new Error(
				`"use browser" script did not finish within ${options.timeoutMs}ms\n` +
					`  file: ${options.userFile}\n` +
					"  hint: a script that calls keepAlive() must call exit() to end the " +
					`run. Raise or remove the limit with ${ENV.RUN_TIMEOUT_MS}.`,
			);
		}
		await sleep(POLL_INTERVAL_MS);
	}
};

const writeInputResult = async (
	view: BrowserView,
	id: string,
	result: { readonly ok?: boolean; readonly error?: string },
): Promise<void> => {
	await view.evaluate(`(() => {
		const state = window.${GLOBAL_EXTERNAL_STATE};
		if (state === undefined || state === null) return false;
		state.inputResults[${JSON.stringify(id)}] = ${JSON.stringify(result)};
		return true;
	})()`);
};

const writeResult = async (
	view: BrowserView,
	id: string,
	result: { readonly path?: string; readonly error?: string },
): Promise<void> => {
	await view.evaluate(`(() => {
		const state = window.${GLOBAL_EXTERNAL_STATE};
		if (state === undefined || state === null) return false;
		state.screenshotResults[${JSON.stringify(id)}] = ${JSON.stringify(result)};
		return true;
	})()`);
};

/** The keys `press()` understands, with the codes the protocol wants. */
const KEYS: Record<
	string,
	{
		readonly key: string;
		readonly code: string;
		readonly keyCode: number;
		readonly text?: string;
	}
> = {
	Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
	Tab: { key: "Tab", code: "Tab", keyCode: 9, text: "\t" },
	Escape: { key: "Escape", code: "Escape", keyCode: 27 },
	Backspace: { key: "Backspace", code: "Backspace", keyCode: 8 },
	Delete: { key: "Delete", code: "Delete", keyCode: 46 },
	Space: { key: " ", code: "Space", keyCode: 32, text: " " },
	ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38 },
	ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40 },
	ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 },
	ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39 },
	Home: { key: "Home", code: "Home", keyCode: 36 },
	End: { key: "End", code: "End", keyCode: 35 },
	PageUp: { key: "PageUp", code: "PageUp", keyCode: 33 },
	PageDown: { key: "PageDown", code: "PageDown", keyCode: 34 },
};

/**
 * Sends one input action.
 *
 * With the Chrome backend the event goes through the DevTools protocol, which
 * produces a trusted event — the kind a page cannot forge, and the kind some
 * sites insist on. The WebKit backend has no protocol access, so the event is
 * dispatched in the page instead: still functional, but untrusted.
 */
const sendInput = async (
	view: BrowserView,
	request: ExternalInputRequest,
): Promise<void> => {
	if (view.cdp === undefined) {
		await dispatchInPage(view, request);
		return;
	}
	// `cdp` is a method on the view and needs the view as its receiver.
	const cdp = (
		method: string,
		params?: Record<string, unknown>,
	): Promise<unknown> =>
		(
			view.cdp as unknown as (
				method: string,
				params?: Record<string, unknown>,
			) => Promise<unknown>
		).call(view, method, params);

	if (request.action === "press") {
		const spec = KEYS[request.key ?? ""];
		if (spec === undefined) {
			throw new Error(`unknown key ${JSON.stringify(request.key ?? "")}`);
		}
		const base = {
			key: spec.key,
			code: spec.code,
			windowsVirtualKeyCode: spec.keyCode,
			nativeVirtualKeyCode: spec.keyCode,
		};
		await cdp("Input.dispatchKeyEvent", {
			type: "keyDown",
			...base,
			...(spec.text === undefined ? {} : { text: spec.text }),
		});
		await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...base });
		return;
	}

	const x = request.x ?? 0;
	const y = request.y ?? 0;
	await cdp("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x,
		y,
		button: "none",
		buttons: 0,
	});
	await cdp("Input.dispatchMouseEvent", {
		type: "mousePressed",
		x,
		y,
		button: "left",
		clickCount: 1,
		buttons: 1,
	});
	await cdp("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		x,
		y,
		button: "left",
		clickCount: 1,
		buttons: 0,
	});
	if (request.action === "type") {
		await cdp("Input.insertText", { text: request.text ?? "" });
	}
};

/** The fallback for a backend without protocol access. */
const dispatchInPage = async (
	view: BrowserView,
	request: ExternalInputRequest,
): Promise<void> => {
	const x = request.x ?? 0;
	const y = request.y ?? 0;
	if (request.action === "press") {
		const key = request.key ?? "";
		// A synthetic key event does not trigger the browser's own default
		// action, so pressing Enter would not submit the form. Ask the form
		// directly, and fall back to the page's submit button.
		if (key === "Enter") {
			await view.evaluate(`(() => {
				const active = document.activeElement;
				if (active && active.form && typeof active.form.requestSubmit === "function") {
					active.form.requestSubmit();
					return "form";
				}
				const button = document.querySelector('button[type="submit"], input[type="submit"]');
				if (button) {
					button.click();
					return "button";
				}
				return "none";
			})()`);
		}
		await view.evaluate(`(() => {
			const el = document.activeElement || document.body;
			el.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true }));
			el.dispatchEvent(new KeyboardEvent("keyup", { key: ${JSON.stringify(key)}, bubbles: true }));
			return true;
		})()`);
		return;
	}
	if (request.action === "type") {
		await view.evaluate(`(() => {
			const el = document.elementFromPoint(${x}, ${y});
			if (!el) return false;
			if (typeof el.focus === "function") el.focus();
			const proto = el.constructor ? el.constructor.prototype : null;
			const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value") : undefined;
			const text = ${JSON.stringify(request.text ?? "")};
			if (setter && typeof setter.set === "function") setter.set.call(el, text);
			else el.value = text;
			el.dispatchEvent(new Event("input", { bubbles: true }));
			return true;
		})()`);
		return;
	}
	await view.evaluate(`(() => {
		const el = document.elementFromPoint(${x}, ${y});
		if (!el) return false;
		if (typeof el.focus === "function") el.focus();
		el.click();
		return true;
	})()`);
};
