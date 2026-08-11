"use browser";

import { expect, test } from "bun:test";

/**
 * A failing `expect()` inside a `setTimeout` callback throws into the event
 * loop, so `done()` is never reached. The harness must report that assertion
 * instead of stalling until its timeout.
 */
test("fails with the assertion thrown from a timer", (done) => {
	window.setTimeout(() => {
		expect(1).toBe(2);
		done();
	}, 10);
});

test("a later test still runs and passes", () => {
	expect(1 + 1).toBe(2);
});
