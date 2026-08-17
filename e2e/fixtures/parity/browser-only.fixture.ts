import { expect, test } from "bun:test";

/**
 * Assertions that cannot run under the host `bun test`: they either need a
 * real DOM, or they check the wording of a use-browser failure message.
 */

test("equality compares DOM nodes structurally", () => {
	const one = document.createElement("div");
	one.innerHTML = "<span>hi</span>";
	const two = document.createElement("div");
	two.innerHTML = "<span>hi</span>";
	expect(one).toEqual(two);
	expect(one).not.toStrictEqual(two);
});

test("string matcher rejects a non-string", () => {
	expect(() => expect(5).toStartWith("5")).toThrow("expected a string");
});

test("mock matcher rejects a non-mock", () => {
	expect(() => expect(() => undefined).toHaveBeenCalled()).toThrow(
		"expected a mock function",
	);
});

test("resolves names the rejection in its message", async () => {
	let message = "";
	try {
		await expect(Promise.reject<number>(new Error("bang"))).resolves.toBe(1);
	} catch (err) {
		message = err instanceof Error ? err.message : String(err);
	}
	expect(message).toContain("expected promise to resolve");
});

test("a custom label prefixes the failure message", () => {
	expect(() => expect(1, "detune start").toBe(2)).toThrow(
		"detune start: expected 1 to be 2",
	);
});
