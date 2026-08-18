import type { Loader } from "bun";

/**
 * The loader Bun should use for a file the plugin passes through untouched.
 * Returning the wrong one would make Bun parse TS as JS, or JSX as plain TS.
 */
export const loaderForPath = (path: string): Loader => {
	if (path.endsWith(".tsx")) return "tsx";
	if (path.endsWith(".jsx")) return "jsx";
	if (path.endsWith(".js") || path.endsWith(".mjs") || path.endsWith(".cjs")) {
		return "js";
	}
	return "ts";
};
