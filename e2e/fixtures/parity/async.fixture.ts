import { expect, test } from "bun:test";

test("resolves compares the fulfilled value", async () => {
	await expect(Promise.resolve(42)).resolves.toBe(42);
	await expect(Promise.resolve({ a: 1 })).resolves.toEqual({ a: 1 });
	await expect(Promise.resolve(1)).resolves.not.toBe(2);
});

test("rejects compares the rejection reason", async () => {
	await expect(Promise.reject(new Error("nope"))).rejects.toThrow("nope");
	await expect(Promise.reject(new Error("nope"))).rejects.toBeInstanceOf(Error);
});

test("resolves fails when the promise rejects", async () => {
	let threw = false;
	try {
		await expect(Promise.reject<number>(new Error("bang"))).resolves.toBe(1);
	} catch {
		threw = true;
	}
	expect(threw).toBeTrue();
});

test("assertion counting is verified", () => {
	expect.assertions(2);
	expect(1).toBe(1);
	expect(2).toBe(2);
});

test("hasAssertions is satisfied by one assertion", () => {
	expect.hasAssertions();
	expect(true).toBeTrue();
});

test("pass and fail escape hatches", () => {
	expect(undefined).pass("always fine");
	expect(() => expect(undefined).fail("boom")).toThrow("boom");
});

test("unreachable throws", () => {
	expect(() => expect.unreachable("should not get here")).toThrow(
		"should not get here",
	);
});

test("custom matchers register through expect.extend", () => {
	expect.extend({
		toBeDivisibleBy(received: unknown, divisor: unknown) {
			const value = received as number;
			const by = divisor as number;
			return {
				pass: value % by === 0,
				message: () => `expected ${value} to be divisible by ${by}`,
			};
		},
	});
	const extended = expect as unknown as (value: unknown) => {
		toBeDivisibleBy(n: number): void;
	};
	extended(9).toBeDivisibleBy(3);
});
