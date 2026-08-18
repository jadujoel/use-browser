/**
 * Public programmatic API.
 *
 * Most users only need the bunfig preload (`use-browser/preload`) and the
 * `"use browser"` directive at the top of their test file. This entry point
 * exists for advanced cases — running a user file against a custom driver,
 * pre-warming the pool from a fixture, or building tooling on top.
 */

export {
	type BrowserPage,
	type BuildBundleOptions,
	type BuildHtmlPageOptions,
	type Bundle,
	type BundleMode,
	buildBundle,
	buildHtmlPage,
} from "./src/build";
export {
	DEFAULT_CONSOLE_DEPTH,
	ENV,
	MODULE_BUN_TEST,
	MODULE_USE_BROWSER_CONTEXT,
	MODULE_USE_BROWSER_SCRIPT,
	MODULE_USER_FILE,
	USE_BROWSER_DIRECTIVE,
} from "./src/constants";
export {
	ControlServer,
	type ControlServerStartOptions,
	type ScreenshotRequest,
	type ScreenshotResponse,
} from "./src/control-server";
export { hasUseBrowserDirective } from "./src/detect-directive";
export {
	type Backend,
	type ConsoleHandler,
	closeSharedDriver,
	getSharedDriver,
	type Lease,
	resetSharedDriverForTesting,
	WebViewDriver,
} from "./src/driver";
export {
	type RegisterBrowserTestsOptions,
	type RunOutcome,
	registerBrowserTests,
	type ThrowTable,
} from "./src/register";
export { resultToError } from "./src/replay";
export {
	type RunScriptAsMainOptions,
	runScriptAsMain,
} from "./src/run-main";
export {
	type RunScriptOptions,
	runScriptWithDriver,
	ScriptRunError,
	type ScriptRunResult,
} from "./src/run-script";
export {
	type RunResult,
	type RunUserFileOptions,
	runUserFileWithDriver,
} from "./src/runner";
export {
	type CaptureScreenshotOptions,
	captureScreenshot,
	DEFAULT_SCREENSHOT_DIR,
	resolveScreenshotDir,
	type ScreenshotFormat,
	type ScreenshotNameRequest,
	ScreenshotNamer,
	type ScreenshotNamerFromOptions,
	type WriteScreenshotOptions,
	writeScreenshot,
} from "./src/screenshot";
export {
	type GeneratedPosition,
	type OriginalPosition,
	type RawSourceMap,
	SourceMap,
	type SourceMapFromJsonOptions,
	type SourceMapFromOptions,
} from "./src/source-map";
export {
	formatStackFrames,
	parseFrame,
	parseStackFrames,
	type RemapSerializedErrorOptions,
	type RemapStackOptions,
	remapSerializedError,
	remapStack,
	type StackFrame,
} from "./src/stack-map";
export type {
	SerializedError,
	TestResult,
	TestResultWithMeta,
} from "./src/types";
export {
	type UseBrowserOptions,
	useBrowser,
} from "./src/use-browser";
export {
	type WrapAsBrowserScriptOptions,
	wrapAsBrowserScript,
} from "./src/wrap-script";
