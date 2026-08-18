import { hasUseBrowserDirective } from "./detect-directive";
import { loaderForPath } from "./loader-for-path";
import { wrapAsHostTest } from "./wrap-source";

// Restrict to filenames that look like test files. Production users will only
// hit `.test.` / `.spec.`; `.fixture.` is included so this package's own e2e
// fixtures work without a separate codepath.
const TEST_FILE_FILTER = /\.(test|spec|fixture)\.(tsx?|jsx?)$/;

Bun.plugin({
	name: "btr-use-browser",
	setup(build) {
		// We always return `{ contents, loader }` rather than `undefined` for
		// pass-through. In Bun's test runner the plugin pipeline overlaps with the
		// module-mock pipeline, and a bare `undefined` is treated as a failed mock
		// rather than a transformer pass-through.
		build.onLoad({ filter: TEST_FILE_FILTER }, async ({ path }) => {
			const src = await Bun.file(path).text();
			const loader = loaderForPath(path);
			if (!hasUseBrowserDirective(src)) {
				return { contents: src, loader };
			}
			return {
				contents: wrapAsHostTest({ userFile: path, source: src }),
				loader: "ts",
			};
		});
	},
});
