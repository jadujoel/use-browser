/**
 * Page entry point for a `"use browser"` script.
 *
 * The test entry (`runtime-entry.ts`) registers tests and reports one result
 * per test. A script has no tests: it runs, it may keep itself alive, and it
 * ends with an exit code. So this entry installs `window.__ubRunScript`, which
 * the host calls once and awaits.
 */

import type { SerializedError } from "../types";
import { patchConsole } from "./console-patch";
import { errorPayload } from "./error-payload";
import { isExternalMode, startExternalRun } from "./external-bridge";
import { scriptLifecycle } from "./script-control";

export type ScriptOutcome =
	| { readonly ok: true; readonly exitCode: number }
	| { readonly ok: false; readonly error: SerializedError };

interface ScriptWindow {
	__ubRunScript?: () => Promise<ScriptOutcome>;
}

interface ErrorEventLike extends Event {
	readonly error?: unknown;
	readonly message?: string;
	readonly filename?: string;
	readonly lineno?: number;
}

interface PromiseRejectionEventLike extends Event {
	readonly reason?: unknown;
}

patchConsole();
scriptLifecycle.enableScriptMode();

// An error that escapes the script's own call stack — a throw inside a
// `setTimeout` callback or an event listener, a rejected floating promise —
// unwinds into the event loop, where only these two events see it. Without
// this, a broken long-lived script would hang until the host timed out.
// `preventDefault` suppresses the engine's own "Uncaught ..." console entry,
// because the host prints the same error with a source-mapped stack.
const failFromEvent = (error: unknown, event: Event): void => {
	event.preventDefault();
	scriptLifecycle.fail(error);
};

window.addEventListener("error", (event: Event) => {
	const e = event as ErrorEventLike;
	if (e.error !== undefined && e.error !== null) {
		failFromEvent(e.error, event);
		return;
	}
	// Some engines report a bare message with no error object. Rebuild an Error
	// so the location the browser knows about is not lost.
	const where =
		e.filename === undefined ? "" : ` (${e.filename}:${e.lineno ?? 0})`;
	failFromEvent(new Error(`${e.message ?? "uncaught error"}${where}`), event);
});

window.addEventListener("unhandledrejection", (event: Event) => {
	failFromEvent((event as PromiseRejectionEventLike).reason, event);
});

// Dynamic-import the user's file so a top-level throw / SyntaxError /
// ReferenceError during its module evaluation is observable here. A top-level
// static `import` would fail this whole module and we would never install
// __ubRunScript, leaving the host with a cryptic error.
const moduleEvaluated: Promise<undefined> = import("btr:user-file").then(
	() => undefined,
	(err: unknown) => {
		scriptLifecycle.fail(err);
		return undefined;
	},
);

const runScript = async (): Promise<ScriptOutcome> => {
	try {
		return {
			ok: true,
			exitCode: await scriptLifecycle.finish(moduleEvaluated),
		};
	} catch (err) {
		return { ok: false, error: errorPayload(err) };
	}
};

// In the default mode the host calls `__ubRunScript()` once and awaits it —
// that evaluate stays in flight for the whole run. In external mode the host
// cannot hold an evaluate (it has to keep polling the shared state instead),
// so the page starts the script itself and records the outcome there.
if (isExternalMode()) {
	startExternalRun(runScript);
} else {
	(window as unknown as ScriptWindow).__ubRunScript = runScript;
}
