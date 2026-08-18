"use browser";

import { expect, test } from "bun:test";
import { exit, keepAlive } from "use-browser/script";

test("keepAlive names the run mode it belongs to", () => {
	expect(() => keepAlive()).toThrow(/keepAlive\(\) is only available/);
});

test("exit names the run mode it belongs to", () => {
	expect(() => exit(0)).toThrow(/exit\(\) is only available/);
});
