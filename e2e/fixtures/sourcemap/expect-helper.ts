import { expect } from "bun:test";

/** Asserts in a module of its own, so the failing frame is not the test file. */
export const expectSquareOf = (value: number, expected: number): void => {
	expect(value * value).toBe(expected);
};
