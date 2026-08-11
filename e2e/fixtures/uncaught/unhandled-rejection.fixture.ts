"use browser";

import { expect, test } from "bun:test";

/**
 * A promise nobody awaits rejects into the event loop. The browser reports it
 * as `unhandledrejection`, and the harness must fail the running test with it.
 */
test("fails on a rejection nobody awaited", async () => {
	void Promise.reject(new Error("BTR_FLOATING_REJECTION"));
	await new Promise((resolve) => window.setTimeout(resolve, 50));
	expect("unreachable").toBe("unreachable");
});
