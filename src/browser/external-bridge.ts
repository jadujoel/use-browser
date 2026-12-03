/**
 * Page side of external-target mode.
 *
 * In the default mode the bundle is served from a loopback control page, and
 * the page reaches the host over HTTP (`window.__btrControlUrl`). That page is
 * same-origin with the channel, but it is also sealed off from the internet.
 *
 * In external mode the host navigates the WebView to a real website and injects
 * the bundle into that page. The script then sees the site's own origin — its
 * cookies, its network, its DOM. The loopback channel is gone: an `https:` page
 * cannot fetch `http://127.0.0.1` (mixed content), and the host holds the
 * WebView's only `evaluate()` for the whole run, so it cannot call back into
 * the page either.
 *
 * What is left is a state object both sides can read. The page pushes a
 * screenshot request into it and polls for the answer; the host drains the
 * requests, writes the files, and writes the answers back.
 */

import { GLOBAL_EXTERNAL_FLAG, GLOBAL_EXTERNAL_STATE } from "../constants";
import type { SerializedError } from "../types";
import type { ScreenshotFormat, ScreenshotOptions } from "./screenshot";

export type ExternalStatus = "running" | "done" | "failed";

export interface ExternalScreenshotRequest {
	readonly id: string;
	readonly name?: string;
	readonly testName?: string;
	readonly format?: ScreenshotFormat;
	readonly quality?: number;
}

/** What the page asks for. Mirrors `ScreenshotOptions`, plus the test name. */
export interface ExternalScreenshotOptions extends ScreenshotOptions {
	readonly testName?: string;
}

export interface ExternalScreenshotResult {
	readonly path?: string;
	readonly error?: string;
}

export interface ExternalState {
	/** True once the bundle has evaluated in the page. */
	loaded: boolean;
	status: ExternalStatus;
	exitCode: number;
	error?: SerializedError;
	screenshotRequests: ExternalScreenshotRequest[];
	screenshotResults: Record<string, ExternalScreenshotResult>;
	inputRequests: ExternalInputRequest[];
	inputResults: Record<string, ExternalInputResult>;
}

/**
 * An input action the page asks the host to perform.
 *
 * The host owns the WebView, and with the Chrome backend it can send real
 * input events over the DevTools protocol — the kind a page cannot forge.
 * The page works out where the target is and asks for the event; the host
 * sends it.
 */
export interface ExternalInputRequest {
	readonly id: string;
	readonly action: "click" | "type" | "press";
	/** Centre of the target, in CSS pixels, for click and type. */
	readonly x?: number;
	readonly y?: number;
	/** Text to insert, for type. */
	readonly text?: string;
	/** Key to press, for press. */
	readonly key?: string;
}

export interface ExternalInputResult {
	readonly ok?: boolean;
	readonly error?: string;
}

interface ExternalGlobals {
	readonly [GLOBAL_EXTERNAL_FLAG]?: unknown;
	[GLOBAL_EXTERNAL_STATE]?: ExternalState;
}

/** True when the bundle was injected into a real website rather than served. */
export const isExternalMode = (): boolean =>
	(globalThis as unknown as ExternalGlobals)[GLOBAL_EXTERNAL_FLAG] === true;

/**
 * The shared state object. The host creates it before injecting the bundle, so
 * it is normally already there; the fallback keeps the page working when the
 * bundle is loaded some other way.
 */
export const externalState = (): ExternalState => {
	const globals = globalThis as unknown as ExternalGlobals;
	const existing = globals[GLOBAL_EXTERNAL_STATE];
	if (existing !== undefined) return existing;
	const created: ExternalState = {
		loaded: false,
		status: "running",
		exitCode: 0,
		screenshotRequests: [],
		screenshotResults: {},
		inputRequests: [],
		inputResults: {},
	};
	globals[GLOBAL_EXTERNAL_STATE] = created;
	return created;
};

/** How long the page waits for the host to answer a screenshot request. */
const SCREENSHOT_TIMEOUT_MS = 30_000;

const delay = (ms: number): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks the host to capture the page and waits for the path back.
 *
 * The host owns the WebView, so only it can take the picture. The request
 * carries the options; the host decides the file name and writes the answer
 * into the shared state.
 */
export const requestScreenshot = async (
	options: ExternalScreenshotOptions,
): Promise<string> => {
	const state = externalState();
	const id = crypto.randomUUID();
	state.screenshotRequests.push({
		id,
		...(options.name === undefined ? {} : { name: options.name }),
		...(options.testName === undefined ? {} : { testName: options.testName }),
		...(options.format === undefined ? {} : { format: options.format }),
		...(options.quality === undefined ? {} : { quality: options.quality }),
	});

	const deadline = Date.now() + SCREENSHOT_TIMEOUT_MS;
	while (Date.now() < deadline) {
		const result = state.screenshotResults[id];
		if (result !== undefined) {
			delete state.screenshotResults[id];
			if (result.path !== undefined) return result.path;
			throw new Error(
				`use-browser: screenshot() failed${
					result.error === undefined ? "" : `\n  cause: ${result.error}`
				}`,
			);
		}
		await delay(25);
	}
	throw new Error(
		"use-browser: screenshot() timed out waiting for the host to capture the page",
	);
};

/**
 * Runs the script and records the outcome in the shared state, so the host can
 * read it without calling into the page.
 */
/**
 * Asks the host to perform an input action and waits for the answer.
 *
 * The host sends the event through the DevTools protocol when it can, so the
 * page sees a trusted event rather than a synthetic one.
 */
export const requestInput = async (
	request: Omit<ExternalInputRequest, "id">,
): Promise<void> => {
	if (!isExternalMode()) {
		throw new Error(
			"use-browser: real input events need external-target mode.\n" +
				"  hint: give the script a target with BTR_TARGET_URL or a " +
				'"@use-browser-target <url>" line, and run it with `bun <file>`.',
		);
	}
	const state = externalState();
	const id = crypto.randomUUID();
	state.inputRequests.push({ id, ...request });

	const deadline = Date.now() + SCREENSHOT_TIMEOUT_MS;
	while (Date.now() < deadline) {
		const result = state.inputResults[id];
		if (result !== undefined) {
			delete state.inputResults[id];
			if (result.ok === true) return;
			throw new Error(
				`use-browser: ${request.action} failed${
					result.error === undefined ? "" : `\n  cause: ${result.error}`
				}`,
			);
		}
		await delay(25);
	}
	throw new Error(
		`use-browser: ${request.action} timed out waiting for the host to send the event`,
	);
};

export const startExternalRun = (
	run: () => Promise<
		| { readonly ok: true; readonly exitCode: number }
		| { readonly ok: false; readonly error: SerializedError }
	>,
): void => {
	const state = externalState();
	state.loaded = true;
	run().then(
		(outcome) => {
			if (outcome.ok) {
				state.status = "done";
				state.exitCode = outcome.exitCode;
				return;
			}
			state.status = "failed";
			state.exitCode = 1;
			state.error = outcome.error;
		},
		(error: unknown) => {
			state.status = "failed";
			state.exitCode = 1;
			state.error = {
				name: "Error",
				message: error instanceof Error ? error.message : String(error),
				...(error instanceof Error && error.stack !== undefined
					? { stack: error.stack }
					: {}),
			};
		},
	);
};
