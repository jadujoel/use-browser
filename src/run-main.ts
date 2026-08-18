import { closeSharedDriver } from "./driver";
import { runScriptWithDriver, ScriptRunError } from "./run-script";

export interface RunScriptAsMainOptions {
	/** Absolute path of the `"use browser"` script. */
	readonly userFile: string;
}

/**
 * Renders a script failure for the terminal.
 *
 * The stack the page produced is already mapped back to the user's source and
 * carries a `Name: message` header. A stack whose frames could not be mapped
 * comes through as-is, so the header is added when it is missing.
 */
const formatFailure = (error: unknown): string => {
	if (!(error instanceof ScriptRunError)) {
		// Everything that reaches here is a host-side failure of the run itself —
		// a failed build, a WebView that would not navigate, a timeout. Their
		// messages already name the file and what to do, and their host stacks
		// only point into this package, so the stack is dropped.
		return error instanceof Error ? error.message : String(error);
	}
	const { name, message, stack } = error.serialized;
	const header = `${name}: ${message}`;
	const body =
		stack === undefined
			? header
			: stack.includes(message)
				? stack
				: `${header}\n${stack}`;
	return error.screenshotPath === undefined
		? body
		: `${body}\n  screenshot: ${error.screenshotPath}`;
};

/**
 * Entry point of the source the run preload generates for a `"use browser"`
 * script. It owns everything the host process needs around one script run:
 * reporting the failure, setting the exit code, and closing the WebView pool so
 * the process can exit.
 *
 * Never throws — a script failure is reported and turned into a non-zero exit
 * code, because a thrown error here would print frames of generated source.
 */
export const runScriptAsMain = async (
	options: RunScriptAsMainOptions,
): Promise<void> => {
	try {
		const result = await runScriptWithDriver({ userFile: options.userFile });
		if (result.exitCode !== 0) process.exitCode = result.exitCode;
	} catch (error) {
		console.error(formatFailure(error));
		process.exitCode = 1;
	} finally {
		closeSharedDriver();
	}
};
