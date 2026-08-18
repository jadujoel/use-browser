import { DEFAULT_CONSOLE_DEPTH, ENV, GLOBAL_CONTROL_URL } from "./constants";
import { bunTestPlugin } from "./plugin";
import { SourceMap } from "./source-map";

/**
 * Which page entry point drives the bundle.
 *
 * `test` registers the user's tests with the in-browser harness and reports one
 * result per test. `script` evaluates the user's module once and reports a
 * single exit code — the `bun <file>` path.
 */
export type BundleMode = "test" | "script";

export interface BuildBundleOptions {
	/** Absolute path to the user's test file or script. */
	readonly userFile: string;
	/** Defaults to `test`. */
	readonly mode?: BundleMode;
}

export interface Bundle {
	/** The bundled JS, with no `sourceMappingURL` comment. */
	readonly code: string;
	/**
	 * Map from bundle positions back to the original files. Undefined when
	 * Bun.build emitted no map, in which case stacks stay unmapped.
	 */
	readonly sourceMap?: SourceMap;
}

export interface BrowserPage {
	/** Full HTML document, ready for `Bun.WebView.navigate`. */
	readonly html: string;
	readonly sourceMap?: SourceMap;
	/**
	 * 1-based line of `html` that the bundle's first line occupies. Browser
	 * stack frames for an inline module script count from the top of the
	 * document, so this offset converts a frame line into a bundle line.
	 */
	readonly bundleStartLine: number;
}

export interface SnapshotInjection {
	/** Saved snapshots for this file, keyed the Jest way. */
	readonly saved: Record<string, string>;
	/** True when the run should overwrite every snapshot it compares. */
	readonly update: boolean;
}

export interface BuildHtmlPageOptions extends BuildBundleOptions {
	/**
	 * Snapshots read from `__snapshots__/<file>.snap` by the host. The page
	 * cannot touch the filesystem, so the values travel in with the document.
	 */
	readonly snapshots?: SnapshotInjection;
	/**
	 * Maximum nesting depth used when the in-browser console patch snapshots
	 * host objects (AudioContext, DOM nodes, etc.) for forwarding to the host.
	 * Defaults to 3 — large enough for typical Web Audio graphs without
	 * blowing up output for deeply nested scene trees.
	 */
	readonly consoleDepth?: number;
	/**
	 * Base URL of the host control channel, from `ControlServer.url`. The page
	 * needs it for `screenshot()`. Omit it and `screenshot()` throws with a
	 * hint instead.
	 */
	readonly controlUrl?: string;
}

const parseDepthEnv = (raw: string | undefined): number | undefined => {
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isFinite(n) || n < 0) return undefined;
	return Math.floor(n);
};

const resolveConsoleDepth = (override: number | undefined): number => {
	if (override !== undefined && override >= 0) return Math.floor(override);
	return parseDepthEnv(process.env[ENV.CONSOLE_DEPTH]) ?? DEFAULT_CONSOLE_DEPTH;
};

const RUNTIME_ENTRY = new URL("./browser/runtime-entry.ts", import.meta.url)
	.pathname;
const SCRIPT_ENTRY = new URL("./browser/script-entry.ts", import.meta.url)
	.pathname;
const SHIM_PATH = new URL("./browser/shim.ts", import.meta.url).pathname;
const CONTEXT_PATH = new URL("./browser/context.ts", import.meta.url).pathname;
const SCRIPT_API_PATH = new URL("./browser/script-api.ts", import.meta.url)
	.pathname;

const entryFor = (mode: BundleMode | undefined): string =>
	mode === "script" ? SCRIPT_ENTRY : RUNTIME_ENTRY;

/**
 * Bundle a user file together with the page entry that drives it — the test
 * harness entry, or the script entry when `mode` is `script`.
 * Returns the JS bundle text (ESM, target browser) and its source map.
 *
 * The map is kept beside the bundle rather than inlined into it. An inline map
 * would roughly double the bytes the WebView has to load for every file, and
 * the host maps the stacks itself.
 *
 * @throws {Error} If `Bun.build` fails or produces no output.
 */
export const buildBundle = async (
	options: BuildBundleOptions,
): Promise<Bundle> => {
	const result = await Bun.build({
		entrypoints: [entryFor(options.mode)],
		target: "browser",
		format: "esm",
		sourcemap: "external",
		plugins: [
			bunTestPlugin({
				userFile: options.userFile,
				shimPath: SHIM_PATH,
				contextPath: CONTEXT_PATH,
				scriptApiPath: SCRIPT_API_PATH,
			}),
		],
	});
	if (!result.success) {
		const reason = result.logs.map((l) => l.message).join("\n");
		throw new Error(`Bun.build failed: ${reason}`);
	}
	const out = result.outputs[0];
	if (out === undefined) {
		throw new Error("Bun.build produced no outputs");
	}
	const code = await out.text();
	const mapArtifact = result.outputs.find((o) => o.kind === "sourcemap");
	if (mapArtifact === undefined) return { code };
	const sourceMap = SourceMap.fromJson({ json: await mapArtifact.text() });
	return sourceMap === undefined ? { code } : { code, sourceMap };
};

/**
 * Wrap a bundle into a minimal HTML page suitable for `Bun.WebView.navigate`.
 *
 * The page also installs a tiny pre-bundle error trap so that any uncaught
 * exception during module evaluation (a syntax error, a top-level throw in
 * the user's file, etc.) is captured on `window.__btrLoadError`. The runner
 * inspects that field after navigation to surface a useful error instead of
 * the cryptic `window.__btrRun is not a function`.
 *
 * @throws {Error} If `Bun.build` fails (delegated from `buildBundle`).
 */
export const buildHtmlPage = async (
	options: BuildHtmlPageOptions,
): Promise<BrowserPage> => {
	const bundle = await buildBundle(options);
	const consoleDepth = resolveConsoleDepth(options.consoleDepth);
	const prefix = [
		"<!doctype html>",
		'<html><head><meta charset="utf-8"><title>use-browser</title></head>',
		"<body>",
		"<script>",
		`window.__btrConsoleDepth = ${JSON.stringify(consoleDepth)};`,
		`window.__btrSnapshots = ${JSON.stringify(options.snapshots?.saved ?? {})};`,
		`window.__btrSnapshotUpdate = ${JSON.stringify(options.snapshots?.update ?? false)};`,
		`window.${GLOBAL_CONTROL_URL} = ${JSON.stringify(options.controlUrl)};`,
		"window.__btrLoadError = undefined;",
		"window.addEventListener('error', function (e) {",
		"  if (window.__btrLoadError !== undefined) return;",
		"  var err = e && e.error;",
		"  window.__btrLoadError = {",
		"    message: (err && err.message) || e.message || String(e),",
		"    stack: err && err.stack ? String(err.stack) : undefined,",
		"    name: err && err.name ? String(err.name) : 'Error',",
		"  };",
		"});",
		"window.addEventListener('unhandledrejection', function (e) {",
		"  if (window.__btrLoadError !== undefined) return;",
		"  var reason = e && e.reason;",
		"  window.__btrLoadError = {",
		"    message: (reason && reason.message) || String(reason),",
		"    stack: reason && reason.stack ? String(reason.stack) : undefined,",
		"    name: (reason && reason.name) || 'UnhandledRejection',",
		"  };",
		"});",
		"</script>",
		'<script type="module">',
	].join("\n");

	const html = [prefix, bundle.code, "</script></body></html>"].join("\n");
	const bundleStartLine = prefix.split("\n").length + 1;
	return bundle.sourceMap === undefined
		? { html, bundleStartLine }
		: { html, bundleStartLine, sourceMap: bundle.sourceMap };
};
