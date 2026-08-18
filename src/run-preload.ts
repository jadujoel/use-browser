import { resolve } from "node:path";
import { hasUseBrowserDirective } from "./detect-directive";
import { loaderForPath } from "./loader-for-path";
import { wrapAsBrowserScript } from "./wrap-script";

/**
 * Preload for `bun <file>` — the run mode counterpart of `./preload.ts`.
 *
 * Register it as a top-level preload:
 *
 * ```toml
 * preload = ["use-browser/run"]
 *
 * [test]
 * preload = ["use-browser/preload"]
 * ```
 *
 * The two never collide: `bun test` loads only the `[test]` preload, and
 * `bun <file>` loads only the top-level one.
 *
 * A file carrying `"use browser"` is replaced by a host-side script that
 * bundles it into a page and runs it in a WebView. Every other file is passed
 * through unchanged.
 */

// Any source file Bun loads, except dependencies. A `"use browser"` directive
// inside node_modules is not ours to act on, and reading every dependency to
// look for one would cost real startup time.
const SOURCE_FILE_FILTER = /^(?!.*[\\/]node_modules[\\/]).*\.(m|c)?[tj]sx?$/;

/** Argv flags that put the entry file in the browser without a directive. */
const FORCE_FLAGS: readonly string[] = ["--useBrowser", "--use-browser"];

/**
 * Absolute path of the entry file when the command line forces browser mode,
 * as in `bun index.ts --useBrowser`. Bun passes unknown arguments through to
 * the script, so the flag is ours to read.
 */
const forcedEntryFile = (): string | undefined => {
	const flagged = process.argv.some((arg) => FORCE_FLAGS.includes(arg));
	if (!flagged) return undefined;
	const entry = process.argv[1];
	if (entry === undefined) return undefined;
	return resolve(process.cwd(), entry);
};

const forcedEntry = forcedEntryFile();

Bun.plugin({
	name: "use-browser-run",
	setup(build) {
		// We always return `{ contents, loader }` rather than `undefined` for
		// pass-through: Bun treats a bare `undefined` from onLoad as a failed
		// module mock and refuses to load the file.
		build.onLoad({ filter: SOURCE_FILE_FILTER }, async ({ path }) => {
			const src = await Bun.file(path).text();
			const runInBrowser = path === forcedEntry || hasUseBrowserDirective(src);
			if (!runInBrowser) {
				return { contents: src, loader: loaderForPath(path) };
			}
			return {
				contents: wrapAsBrowserScript({ userFile: path }),
				loader: "ts",
			};
		});
	},
});
