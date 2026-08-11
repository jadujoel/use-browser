"use browser";

import { expect, test } from "bun:test";

test("fails on a known line", () => {
	const heading = document.createElement("h1");
	heading.textContent = "hello";
	document.body.append(heading);
	expect(heading.textContent).toBe("BTR_EXPECTED_TEXT");
});
