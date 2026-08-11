"use browser";

import { test } from "bun:test";
import { expectSquareOf } from "./expect-helper";

test("fails inside an imported helper", () => {
	expectSquareOf(3, 10);
});
