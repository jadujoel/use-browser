import { expect, mock, test } from "bun:test";

test("an unknown matcher names itself", () => {
	const loose = expect as unknown as (v: unknown) => Record<string, unknown>;
	let message = "";
	try {
		(loose(1).toBeAwesome as () => void)();
	} catch (err) {
		message = err instanceof Error ? err.message : String(err);
	}
	expect(message).toContain("toBeAwesome is not a matcher in use-browser");
});

test("mock.module reports the bundling limitation", () => {
	expect(() => mock.module("fs", () => ({}))).toThrow(
		"is not supported by use-browser",
	);
});

test("expect.resolvesTo reports the async limitation", () => {
	expect(() =>
		expect({ a: 1 }).toEqual({ a: expect.resolvesTo.anything() }),
	).toThrow("is not supported by use-browser");
});
