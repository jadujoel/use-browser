"use browser";

import { expect, test } from "bun:test";

test("writes and matches a snapshot file", () => {
	expect({ browser: true, count: 2 }).toMatchSnapshot();
});
