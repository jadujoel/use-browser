import { expect, test } from "bun:test";

test("type predicates", () => {
	expect("hi").toBeString();
	expect(1).toBeNumber();
	expect(1n).not.toBeNumber();
	expect(true).toBeBoolean();
	expect(true).toBeTrue();
	expect(false).toBeFalse();
	expect(Symbol("s")).toBeSymbol();
	expect(() => undefined).toBeFunction();
	expect({}).toBeObject();
	expect([]).toBeArray();
	expect([1, 2]).toBeArrayOfSize(2);
	expect(new Date()).toBeDate();
	expect(new Date()).toBeValidDate();
	expect(new Date("nope")).not.toBeValidDate();
	expect(null).toBeNil();
	expect(undefined).toBeNil();
	expect(1).toBeTypeOf("number");
});

test("number predicates", () => {
	expect(4).toBeEven();
	expect(3).toBeOdd();
	expect(3).toBeInteger();
	expect(3.5).not.toBeInteger();
	expect(1).toBeFinite();
	expect(Number.POSITIVE_INFINITY).not.toBeFinite();
	expect(2).toBePositive();
	expect(-2).toBeNegative();
	expect(5).toBeWithin(1, 10);
	expect(10).not.toBeWithin(1, 10);
	expect(0.1 + 0.2).toBeCloseTo(0.3);
});

test("emptiness", () => {
	expect("").toBeEmpty();
	expect([]).toBeEmpty();
	expect(new Map()).toBeEmpty();
	expect(new Set()).toBeEmpty();
	expect({}).toBeEmptyObject();
	expect({ a: 1 }).not.toBeEmptyObject();
});

test("string matchers", () => {
	expect("hello world").toStartWith("hello");
	expect("hello world").toEndWith("world");
	expect("hello world").toInclude("lo wo");
	expect("aXbXc").toIncludeRepeated("X", 2);
	expect(" a  b ").toEqualIgnoringWhitespace("ab");
	expect("hello").toMatch(/ell/);
});

test("comparison matchers", () => {
	expect(2).toBeGreaterThan(1);
	expect(2).toBeGreaterThanOrEqual(2);
	expect(1).toBeLessThan(2);
	expect(1).toBeLessThanOrEqual(1);
	expect(2).toBeOneOf([1, 2, 3]);
	expect(new Error("x")).toBeInstanceOf(Error);
});

test("toSatisfy and unreachable branches", () => {
	expect(4).toSatisfy((v) => (v as number) % 2 === 0);
	expect(4).not.toSatisfy((v) => (v as number) % 2 === 1);
});

test("throwing", () => {
	const boom = (): never => {
		throw new TypeError("boom happened");
	};
	expect(boom).toThrow();
	expect(boom).toThrow("boom");
	expect(boom).toThrow(/boom/);
	expect(boom).toThrow(TypeError);
	expect(boom).toThrowError(new TypeError("boom happened"));
	expect(() => undefined).not.toThrow();
});
