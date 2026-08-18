import type { TestResult } from "../types";
import { SENTINEL_PREFIX } from "../types";
import { patchConsole } from "./console-patch";
import { errorPayload } from "./error-payload";
import { harness } from "./harness";
import { collectSnapshots } from "./snapshots";

interface BtrWindow {
	__btrRun?: () => Promise<TestResult[]>;
	__btrLoadError?: { message: string; stack?: string; name?: string };
	/** Snapshots this run compared or created, for the host to persist. */
	__btrRecordedSnapshots?: Record<string, string>;
}

const btrWindow = window as unknown as BtrWindow;

patchConsole();

// ---------------------------------------------------------------------------
// User-file loading + harness entry point
// ---------------------------------------------------------------------------

// Dynamic-import the user's file so a top-level throw / SyntaxError /
// ReferenceError during the user's module evaluation is observable here.
// A top-level static `import` would fail this whole module and we'd never
// install __btrRun, leaving the host with a cryptic error.
const userFileLoaded: Promise<undefined> = import("btr:user-file").then(
	() => undefined,
	(err: unknown) => {
		btrWindow.__btrLoadError = errorPayload(err);
		return undefined;
	},
);

const run = async (): Promise<TestResult[]> => {
	await userFileLoaded;
	const loadError = btrWindow.__btrLoadError;
	if (loadError !== undefined) {
		const err = new Error(loadError.message);
		if (loadError.name !== undefined) err.name = loadError.name;
		if (loadError.stack !== undefined) err.stack = loadError.stack;
		throw err;
	}
	const results = await harness.run();
	btrWindow.__btrRecordedSnapshots = collectSnapshots();
	for (const r of results) {
		console.log(`${SENTINEL_PREFIX}${JSON.stringify(r)}`);
	}
	return results;
};

btrWindow.__btrRun = run;
