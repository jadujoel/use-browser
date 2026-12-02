/**
 * Writing a PNG of the current page state, from the host side.
 *
 * Two callers want this. The runner takes a screenshot when a test or script
 * fails, and never lets a failed screenshot mask that failure. The control
 * server takes one because the page asked for it through `screenshot()`, and
 * there a failure has to reach the caller.
 */

import { ENV } from "./constants";
import type { BrowserView, ScreenshotFormat } from "./view";

/** Image formats a capture accepts. `webp` requires Chrome. */
export type { ScreenshotFormat } from "./view";

export interface CaptureScreenshotOptions {
	readonly view: BrowserView;
	/** Absolute path of the `"use browser"` file, used to name the file. */
	readonly userFile: string;
	/**
	 * Directory to write into. Defaults to `BTR_SCREENSHOTS_DIR`, and to
	 * `./test-results` when that is unset.
	 */
	readonly dir?: string;
}

export interface WriteScreenshotOptions {
	readonly view: BrowserView;
	/** Where to write, including the extension. */
	readonly path: string;
	/** Defaults to `png`. */
	readonly format?: ScreenshotFormat;
	/** Compression quality for JPEG and WebP, 0-100. Ignored for PNG. */
	readonly quality?: number;
}

export interface ScreenshotNamerFromOptions {
	/** Absolute path of the `"use browser"` file. */
	readonly userFile: string;
	/**
	 * Directory to write into. Defaults to `BTR_SCREENSHOTS_DIR`, and to
	 * `./test-results` when that is unset.
	 */
	readonly dir?: string;
}

export interface ScreenshotNameRequest {
	/** Explicit base name. Slugified, so it cannot escape the directory. */
	readonly name?: string;
	/** Name of the test that asked, when the call came from inside one. */
	readonly testName?: string;
	/** Defaults to `png`. */
	readonly format?: ScreenshotFormat;
}

export const DEFAULT_SCREENSHOT_DIR = "./test-results" as const;

const EXTENSIONS = {
	png: "png",
	jpeg: "jpg",
	webp: "webp",
} as const;

/** `BTR_SCREENSHOTS_DIR` moves every screenshot of a run somewhere else. */
export const resolveScreenshotDir = (dir?: string): string => {
	if (dir !== undefined && dir !== "") return dir;
	const fromEnv = process.env[ENV.SCREENSHOTS_DIR];
	return fromEnv === undefined || fromEnv === ""
		? DEFAULT_SCREENSHOT_DIR
		: fromEnv;
};

export const slugify = (input: string): string => {
	const base = input.split("/").pop() ?? input;
	const noExt = base.replace(/\.[tj]sx?$/, "");
	return noExt.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "") || "test";
};

/**
 * Turns a page-side request into a path under one directory.
 *
 * Auto-generated names always carry a counter, so a second `screenshot()` in
 * the same test writes a second file instead of overwriting the first, and so
 * they never collide with the `<file>.png` the failure path writes. An explicit
 * name is used as given, and only grows a counter when it repeats.
 */
export class ScreenshotNamer {
	private readonly counts = new Map<string, number>();

	private constructor(
		private readonly dir: string,
		private readonly fileSlug: string,
	) {}

	static from = (options: ScreenshotNamerFromOptions): ScreenshotNamer =>
		new ScreenshotNamer(
			resolveScreenshotDir(options.dir),
			slugify(options.userFile),
		);

	next = (request: ScreenshotNameRequest = {}): string => {
		const explicit = request.name !== undefined && request.name !== "";
		const base = explicit
			? slugify(request.name ?? "")
			: this.autoBase(request.testName);
		const n = (this.counts.get(base) ?? 0) + 1;
		this.counts.set(base, n);
		const suffix = explicit && n === 1 ? "" : `-${n}`;
		const ext = EXTENSIONS[request.format ?? "png"];
		return `${this.dir}/${base}${suffix}.${ext}`;
	};

	private autoBase = (testName: string | undefined): string =>
		testName === undefined || testName === ""
			? this.fileSlug
			: `${this.fileSlug}-${slugify(testName)}`;
}

/**
 * Writes an image of the current page state to `path` and returns the path.
 *
 * @throws {Error} if the view cannot be captured or the file cannot be written.
 */
export const writeScreenshot = async (
	options: WriteScreenshotOptions,
): Promise<string> => {
	const bytes = await options.view.capturePng({
		format: options.format ?? "png",
		...(options.quality === undefined ? {} : { quality: options.quality }),
	});
	await Bun.write(options.path, bytes);
	return options.path;
};

/**
 * Writes a PNG of the current page state and returns its path.
 *
 * Best-effort: returns undefined when the screenshot cannot be taken or
 * written, because a failed screenshot must never mask the failure that asked
 * for it.
 */
export const captureScreenshot = async (
	options: CaptureScreenshotOptions,
): Promise<string | undefined> => {
	const candidate = `${resolveScreenshotDir(options.dir)}/${slugify(options.userFile)}.png`;
	try {
		return await writeScreenshot({ view: options.view, path: candidate });
	} catch {
		return undefined;
	}
};
