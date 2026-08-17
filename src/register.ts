import { describe, test } from "bun:test";
import { resultToError } from "./replay";
import type { RunResult } from "./runner";
import {
	formatStackFrames,
	parseStackFrames,
	type StackFrame,
} from "./stack-map";
import type { SerializedError } from "./types";

/**
 * Host-side registration of the tests that ran in the browser.
 *
 * This lives in its own module so the frames it contributes name this file
 * instead of the user's. The generated wrapper replaces the user's source, so
 * every frame raised inside the wrapper is reported against the user's path at
 * a line that file does not have.
 */

/** One `throw` site per line of the user's file. Index `n` throws on line `n + 1`. */
export type ThrowTable = ReadonlyArray<(error: Error) => void>;

export type RunOutcome =
	| { readonly ok: true; readonly value: RunResult }
	| { readonly ok: false; readonly error: Error };

export interface RegisterBrowserTestsOptions {
	/** Absolute path of the `"use browser"` file. */
	readonly userFile: string;
	readonly throwAt: ThrowTable;
	readonly outcome: RunOutcome;
}

const framesOf = (error: SerializedError | undefined): StackFrame[] =>
	error?.stack === undefined ? [] : parseStackFrames(error.stack);

/**
 * Rethrows a browser failure from the host so `bun test` points at the line the
 * user wrote.
 *
 * The reporter takes its location from the position of the `throw` statement
 * and ignores any `stack` assigned to the error, so the throw is routed through
 * the table entry for the failing line. When the failure happened outside the
 * user's file — inside a helper module — no entry fits, and the mapped browser
 * frames go into the message instead so the location is not lost.
 *
 * @throws {Error} always — it rethrows the error it is given.
 */
const rethrowAtUserLine = (
	error: Error,
	serialized: SerializedError | undefined,
	options: RegisterBrowserTestsOptions,
): never => {
	const frames = framesOf(serialized);
	const userFrame = frames.find((f) => f.file === options.userFile);
	if (frames.length > 0 && frames[0] !== userFrame) {
		error.message = `${error.message}\n${formatStackFrames(frames)}`;
	}
	const thrower =
		userFrame === undefined ? undefined : options.throwAt[userFrame.line - 1];
	if (thrower !== undefined) thrower(error);
	throw error;
};

/**
 * Registers one host-side `bun:test` test per browser-side test, so the
 * reporter, `--bail`, JUnit output, and timing all work per test.
 */
export const registerBrowserTests = (
	options: RegisterBrowserTestsOptions,
): void => {
	describe(options.userFile, () => {
		if (!options.outcome.ok) {
			const err = options.outcome.error;
			test("<file run>", () => {
				rethrowAtUserLine(
					err,
					{
						name: err.name,
						message: err.message,
						...(err.stack === undefined ? {} : { stack: err.stack }),
					},
					options,
				);
			});
			return;
		}
		for (const result of options.outcome.value.results) {
			// A browser-side skip or todo must stay a skip or todo in the host
			// report, otherwise `bun test` counts it as a pass.
			if (result.status === "skip") {
				test.skip(result.name, () => undefined);
				continue;
			}
			if (result.status === "todo") {
				test.todo(result.name, () => undefined);
				continue;
			}
			test(result.name, () => {
				if (result.ok) return;
				rethrowAtUserLine(resultToError(result), result.error, options);
			});
		}
	});
};
