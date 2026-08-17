"use browser";

import { expect, test } from "bun:test";

test("browser test passes", () => {
	expect(document.title).toBeString();
});

test.skip("browser test is skipped", () => {
	throw new Error("must not run");
});

test.todo("browser test is a todo", () => undefined);
