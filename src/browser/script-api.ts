/**
 * Page-side API of a `"use browser"` script — the module users import as
 * `use-browser/script`.
 *
 * A script that finishes during module evaluation needs none of this. Import
 * it when the script keeps working after the module settles:
 *
 * ```ts
 * "use browser";
 * import { exit, keepAlive } from "use-browser/script";
 *
 * keepAlive();
 * const ctx = new AudioContext();
 * setTimeout(() => {
 *   console.log("state:", ctx.state);
 *   exit();
 * }, 500);
 * ```
 */

import {
	type ScreenshotFormat,
	type ScreenshotOptions,
	screenshot,
} from "./screenshot";
import { scriptLifecycle } from "./script-control";

export type { ExternalInputRequest } from "./external-bridge";
export { click, PRESSABLE_KEYS, press, type } from "./input-api";

/**
 * Captures the page as it looks now. Same function the test API exposes — a
 * script and a test both reach the host through the control channel.
 */
export { type ScreenshotFormat, type ScreenshotOptions, screenshot };

/**
 * Keeps the run open after module evaluation settles. Call it during module
 * evaluation, then call `exit()` when the script is done.
 *
 * @throws {Error} when called from a `bun test` browser test.
 */
export const keepAlive = (): void => {
	scriptLifecycle.keepAlive();
};

/**
 * Ends the run now. `code` becomes the exit code of the `bun <file>` process
 * and defaults to `0`. Later calls are ignored.
 *
 * @throws {Error} when called from a `bun test` browser test.
 */
export const exit = (code?: number): void => {
	scriptLifecycle.exit(code);
};
