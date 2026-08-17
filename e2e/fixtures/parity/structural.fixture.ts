import { expect, test } from "bun:test";

test("toEqual ignores undefined properties, toStrictEqual does not", () => {
	const withUndefined: Record<string, unknown> = { a: 1, b: undefined };
	expect(withUndefined).toEqual({ a: 1 });
	expect(withUndefined).not.toStrictEqual({ a: 1 });
});

test("toStrictEqual compares prototypes", () => {
	class Point {
		constructor(
			readonly x: number,
			readonly y: number,
		) {}
	}
	expect(new Point(1, 2)).toEqual({ x: 1, y: 2 });
	expect(new Point(1, 2)).not.toStrictEqual({ x: 1, y: 2 });
	expect(new Point(1, 2)).toStrictEqual(new Point(1, 2));
});

test("toMatchObject compares a recursive subset", () => {
	expect({ a: 1, nested: { b: 2, c: 3 } }).toMatchObject({ nested: { b: 2 } });
	expect({ a: 1 }).not.toMatchObject({ a: 2 });
});

test("equality handles Map, Set, Date, RegExp, and typed arrays", () => {
	expect(new Map([["a", 1]])).toEqual(new Map([["a", 1]]));
	expect(new Set([1, 2])).toEqual(new Set([2, 1]));
	expect(new Date(10)).toEqual(new Date(10));
	expect(/ab/g).toEqual(/ab/g);
	expect(new Uint8Array([1, 2])).toEqual(new Uint8Array([1, 2]));
	expect(new Uint8Array([1, 2])).not.toEqual(new Int8Array([1, 2]));
});

test("equality survives circular references", () => {
	interface Node {
		self?: Node;
		value: number;
	}
	const a: Node = { value: 1 };
	a.self = a;
	const b: Node = { value: 1 };
	b.self = b;
	expect(a).toEqual(b);
});

test("toHaveProperty walks dotted and bracketed paths", () => {
	const value = { a: { b: [{ c: 42 }] } };
	expect(value).toHaveProperty("a.b");
	expect(value).toHaveProperty("a.b[0].c", 42);
	expect(value).toHaveProperty(["a", "b", 0, "c"], 42);
	expect(value).not.toHaveProperty("a.missing");
});

test("containment matchers", () => {
	expect([1, 2, 3]).toContain(2);
	expect("hello").toContain("ell");
	expect(new Set([1])).toContain(1);
	expect([{ a: 1 }]).toContainEqual({ a: 1 });
	expect([1, 2]).toHaveLength(2);
});

test("key and value matchers", () => {
	const value: Record<string, number> = { a: 1, b: 2 };
	expect(value).toContainKey("a");
	expect(value).toContainKeys(["a", "b"]);
	expect(value).toContainAllKeys(["b", "a"]);
	expect(value).toContainAnyKeys(["a", "z"]);
	expect(value).toContainValue(1);
	expect(value).toContainValues([1, 2]);
	expect(value).toContainAllValues([2, 1]);
	expect(value).toContainAnyValues([1, 99]);
	expect(value).not.toContainKey("z");
});

test("asymmetric matchers nest inside expected values", () => {
	expect({ id: 7, name: "ada" }).toEqual({
		id: expect.any(Number),
		name: expect.stringContaining("ad"),
	});
	expect([1, 2, 3]).toEqual(expect.arrayContaining([2, 1]));
	expect({ a: 1, b: 2 }).toEqual(expect.objectContaining({ a: 1 }));
	expect("hello").toEqual(expect.stringMatching(/ell/));
	expect(0.3).toEqual(expect.closeTo(0.1 + 0.2));
	expect({ v: 1 }).toEqual({ v: expect.anything() });
	expect([1, 5]).not.toEqual(expect.arrayContaining([9]));
	expect({ a: 1 }).toEqual(expect.not.objectContaining({ a: 2 }));
});
