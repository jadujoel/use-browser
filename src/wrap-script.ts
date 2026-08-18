const RUN_MAIN_PATH = new URL("./run-main.ts", import.meta.url).pathname;

export interface WrapAsBrowserScriptOptions {
	/** Absolute path of the `"use browser"` script. */
	readonly userFile: string;
}

/**
 * Replacement source for a script carrying the `"use browser"` directive.
 *
 * The user's own source never runs on the host: it is bundled into the page
 * instead, together with everything it imports. What the host loads in its
 * place is one top-level await that runs the page and reports the outcome.
 *
 * The test path (`wrap-source.ts`) needs a throw table so `bun test` draws its
 * code frame at the right line. A script has no reporter to satisfy — the
 * failure is printed by `runScriptAsMain` with an already-mapped stack — so the
 * wrapper stays this small.
 */
export const wrapAsBrowserScript = (
	options: WrapAsBrowserScriptOptions,
): string =>
	[
		`import { runScriptAsMain } from ${JSON.stringify(RUN_MAIN_PATH)};`,
		`await runScriptAsMain({ userFile: ${JSON.stringify(options.userFile)} });`,
		``,
	].join("\n");
