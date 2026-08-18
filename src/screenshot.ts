export interface CaptureScreenshotOptions {
	readonly view: Bun.WebView;
	/** Absolute path of the `"use browser"` file, used to name the file. */
	readonly userFile: string;
	/** Directory to write into. Defaults to `./test-results`. */
	readonly dir?: string;
}

const DEFAULT_DIR = "./test-results" as const;

const slugify = (input: string): string => {
	const base = input.split("/").pop() ?? input;
	const noExt = base.replace(/\.[tj]sx?$/, "");
	return noExt.replace(/[^a-z0-9]+/gi, "_").replace(/^_+|_+$/g, "") || "test";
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
	const candidate = `${options.dir ?? DEFAULT_DIR}/${slugify(options.userFile)}.png`;
	try {
		const buf = await options.view.screenshot({
			encoding: "buffer",
			format: "png",
		});
		await Bun.write(candidate, buf);
		return candidate;
	} catch {
		return undefined;
	}
};
