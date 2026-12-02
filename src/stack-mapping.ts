import type { BrowserPage } from "./build";
import type { SourceMap } from "./source-map";
import { remapSerializedError } from "./stack-map";
import type { SerializedError } from "./types";

/**
 * Frames inside the in-browser harness (the `expect` implementation, the
 * runner loop) sit above and below the user's own frame. Hiding them leaves
 * the user's line at the top, which is the line `bun test` draws its code
 * frame from.
 */
const HARNESS_PREFIXES: readonly string[] = [
	new URL("./browser/", import.meta.url).pathname,
];

export interface StackMapping {
	readonly sourceMap: SourceMap;
	readonly bundleStartLine: number;
}

/** The mapping for a built page, or undefined when Bun.build emitted no map. */
export const stackMappingOf = (page: BrowserPage): StackMapping | undefined =>
	page.sourceMap === undefined
		? undefined
		: { sourceMap: page.sourceMap, bundleStartLine: page.bundleStartLine };

/**
 * The mapping for a bundle injected as its own module.
 *
 * An inline module script counts its frames from the top of the document, so
 * the page has to say where the bundle starts. A module loaded on its own — a
 * blob URL, say — counts from the top of the bundle, so its frames are already
 * bundle lines.
 */
export const externalMapping = (
	sourceMap: SourceMap | undefined,
): StackMapping | undefined =>
	sourceMap === undefined ? undefined : { sourceMap, bundleStartLine: 1 };

/**
 * Rewrites a browser-side stack so its frames name the user's own files and
 * lines. Returns the error unchanged when the page carries no source map.
 */
export const mapSerializedError = (
	error: SerializedError,
	mapping: StackMapping | undefined,
): SerializedError => {
	if (mapping === undefined) return error;
	return remapSerializedError({
		error,
		map: mapping.sourceMap,
		bundleStartLine: mapping.bundleStartLine,
		hidePrefixes: HARNESS_PREFIXES,
	});
};
