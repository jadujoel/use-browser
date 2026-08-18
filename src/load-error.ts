/**
 * The payload the page's inline error trap records on `window.__btrLoadError`
 * when module evaluation fails. See the prefix script in `./build.ts`.
 */
export interface BrowserLoadError {
	readonly message: string;
	readonly stack?: string;
	readonly name?: string;
}

const isBrowserLoadError = (v: unknown): v is BrowserLoadError =>
	typeof v === "object" &&
	v !== null &&
	typeof (v as { message?: unknown }).message === "string";

/**
 * Reads the page's recorded module-evaluation error, if there is one. Returns
 * undefined when the page has no error to report or cannot be reached.
 */
export const probeLoadError = async (view: {
	evaluate: (source: string) => Promise<unknown>;
}): Promise<BrowserLoadError | undefined> => {
	try {
		const raw = await view.evaluate("window.__btrLoadError ?? null");
		return isBrowserLoadError(raw) ? raw : undefined;
	} catch {
		return undefined;
	}
};
