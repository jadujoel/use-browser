import { expect, test } from "bun:test";

test("toBeCloseTo default precision", () => {
	expect(0.1 + 0.2).toBeCloseTo(0.3);
});

test("toBeCloseTo explicit digits", () => {
	expect(427.0).toBeCloseTo(427.004, 2);
});

test("toBeCloseTo negation", () => {
	expect(440).not.toBeCloseTo(50);
});

test("toBeCloseTo infinity", () => {
	expect(Number.POSITIVE_INFINITY).toBeCloseTo(Number.POSITIVE_INFINITY);
	expect(Number.POSITIVE_INFINITY).not.toBeCloseTo(Number.NEGATIVE_INFINITY);
});

test("toBeCloseTo failure carries matcher name", () => {
	expect(440).toBeCloseTo(50);
});

test("custom label prefixes the failure message", () => {
	expect(1, "detune start").toBe(2);
});

test("custom label survives negation", () => {
	expect(1, "detune end").not.toBe(1);
});
