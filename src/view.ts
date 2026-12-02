/**
 * What the host needs from a browser.
 *
 * Two things implement it. `bunView` wraps a `Bun.WebView`, which is
 * headless — WebKit on macOS, Chrome elsewhere — and cheap to start. The CDP
 * view drives a Chrome that is already running, which is visible on screen and
 * can hold a real profile.
 *
 * The two differ in more than visibility: the CDP view can send input events
 * through the DevTools protocol, so the page receives trusted events, the
 * kind it cannot forge. `cdp` is therefore optional.
 */

/** Image formats a capture accepts. `webp` requires Chrome. */
export type ScreenshotFormat = "png" | "jpeg" | "webp";

export interface CaptureOptions {
	/** Defaults to `png`. */
	readonly format?: ScreenshotFormat;
	/** Compression quality for JPEG and WebP, 0-100. Ignored for PNG. */
	readonly quality?: number;
}

export interface BrowserView {
	/** Load a URL and wait for the load event. */
	navigate(url: string): Promise<void>;
	/** Evaluate an expression in the page and return its value. */
	evaluate(expression: string): Promise<unknown>;
	/** Capture the page as it looks now. */
	capturePng(options?: CaptureOptions): Promise<Uint8Array>;
	/**
	 * Send a DevTools protocol command. Only the CDP view has this, and only
	 * it can send input events a page cannot forge.
	 */
	cdp?(method: string, params?: Record<string, unknown>): Promise<unknown>;
	/** Release the browser. */
	close(): void;
}

/** Adapts a `Bun.WebView` to the interface the host uses. */
export const bunView = (view: Bun.WebView): BrowserView => ({
	navigate: async (url: string) => {
		await view.navigate(url);
	},
	evaluate: async (expression: string) => await view.evaluate(expression),
	capturePng: async (options?: CaptureOptions) => {
		const buffer = await view.screenshot({
			encoding: "buffer",
			format: options?.format ?? "png",
			...(options?.quality === undefined ? {} : { quality: options.quality }),
		});
		return new Uint8Array(buffer);
	},
	close: () => {
		view.close();
	},
});
