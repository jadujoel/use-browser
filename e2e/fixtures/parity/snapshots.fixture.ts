import { expect, test } from "bun:test";

test("object snapshot", () => {
	expect({ b: 2, a: 1 }).toMatchSnapshot();
});

test("string snapshot with a hint", () => {
	expect("hello").toMatchSnapshot("greeting");
});

test("error message snapshot", () => {
	expect(() => {
		throw new Error("kaboom");
	}).toThrowErrorMatchingSnapshot();
});

test("inline snapshots report the limitation", () => {
	expect(() => expect(1).toMatchInlineSnapshot()).toThrow(
		"inline snapshots are not supported",
	);
});
