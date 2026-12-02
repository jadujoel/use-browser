/**
 * Page-side `screenshot()` — captures whatever is on the page right now.
 *
 * The page has no way to capture itself, so the call travels to the host over
 * the control channel the host injected as `window.__btrControlUrl`. The host
 * captures its `Bun.WebView`, writes the file, and answers with the path. The
 * page awaits that answer, so the image shows the DOM as it was at the call.
 */

import { CONTROL_ROUTE_SCREENSHOT, GLOBAL_CONTROL_URL } from "../constants";
import { peekCurrentTestName } from "./current-test";
import { isExternalMode, requestScreenshot } from "./external-bridge";

/** Image formats the host accepts. `webp` requires the Chrome backend. */
export type ScreenshotFormat = "png" | "jpeg" | "webp";

export interface ScreenshotOptions {
	/**
	 * Base name of the file, without a directory or an extension. Defaults to
	 * the test file name, the current test name, and a counter.
	 */
	readonly name?: string;
	/** Defaults to `png`. */
	readonly format?: ScreenshotFormat;
	/** Compression quality for JPEG and WebP, 0-100. Ignored for PNG. */
	readonly quality?: number;
}

interface ControlWindow {
	readonly [GLOBAL_CONTROL_URL]?: string;
}

const NO_CHANNEL_HINT =
	"use-browser: screenshot() needs the host control channel, and this page " +
	'has none.\n  hint: it is available inside a "use browser" test run by ' +
	'`bun test` and inside a "use browser" script run by `bun <file>`. A page ' +
	"driven directly through Bun.WebView has to take its own screenshots with " +
	"view.screenshot().";

const controlUrl = (): string => {
	const url = (globalThis as unknown as ControlWindow)[GLOBAL_CONTROL_URL];
	if (typeof url !== "string" || url === "") throw new Error(NO_CHANNEL_HINT);
	return url;
};

const asOptions = (
	nameOrOptions: string | ScreenshotOptions | undefined,
): ScreenshotOptions =>
	typeof nameOrOptions === "string"
		? { name: nameOrOptions }
		: (nameOrOptions ?? {});

const errorFrom = async (response: Response): Promise<Error> => {
	const detail = await response.text().catch(() => "");
	return new Error(
		`use-browser: screenshot() failed (HTTP ${response.status})` +
			(detail === "" ? "" : `\n  cause: ${detail}`),
	);
};

/**
 * Captures the current page and returns the path the host wrote it to.
 *
 * Call it with nothing to get `test-results/<file>-<test>-<n>.png`, with a
 * string to name the file, or with options to pick a format.
 *
 * ```ts
 * await screenshot();               // test-results/my_test-renders_ok-1.png
 * await screenshot("hero");         // test-results/hero.png
 * await screenshot({ name: "hero", format: "jpeg", quality: 90 });
 * ```
 *
 * @throws {Error} when the page has no control channel, or the host could not
 *   capture or write the image.
 */
export const screenshot = async (
	nameOrOptions?: string | ScreenshotOptions,
): Promise<string> => {
	const options = asOptions(nameOrOptions);
	const testName = peekCurrentTestName();
	// In external mode the page is a real website, so the loopback channel is
	// out of reach. The shared state object carries the request instead.
	if (isExternalMode()) {
		return await requestScreenshot({
			...options,
			...(testName === undefined ? {} : { testName }),
		});
	}
	const response = await fetch(`${controlUrl()}/${CONTROL_ROUTE_SCREENSHOT}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			...(options.name === undefined ? {} : { name: options.name }),
			...(testName === undefined ? {} : { testName }),
			...(options.format === undefined ? {} : { format: options.format }),
			...(options.quality === undefined ? {} : { quality: options.quality }),
		}),
	});
	if (!response.ok) throw await errorFrom(response);
	const body = (await response.json()) as { readonly path?: unknown };
	if (typeof body.path !== "string") {
		throw new Error("use-browser: screenshot() got no path back from the host");
	}
	return body.path;
};
