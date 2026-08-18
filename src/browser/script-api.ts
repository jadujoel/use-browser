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

import { scriptLifecycle } from "./script-control";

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
