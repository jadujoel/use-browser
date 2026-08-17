import {
	describe,
	expect,
	onTestFinished,
	setDefaultTimeout,
	test,
	xtest,
} from "bun:test";

setDefaultTimeout(10_000);

test("plain test runs", () => {
	expect(1).toBe(1);
});

test.skip("skipped test", () => {
	throw new Error("must not run");
});

test.todo("todo test", () => undefined);

xtest("xtest is skipped", () => {
	throw new Error("must not run");
});

test.failing("failing test is expected to throw", () => {
	throw new Error("expected failure");
});

test.if(true)("if(true) runs", () => {
	expect(true).toBeTrue();
});

test.if(false)("if(false) is skipped", () => {
	throw new Error("must not run");
});

test.skipIf(true)("skipIf(true) is skipped", () => {
	throw new Error("must not run");
});

test.todoIf(true)("todoIf(true) is a todo", () => {
	throw new Error("must not run");
});

test.each([
	[1, 2, 3],
	[2, 3, 5],
])("adds %i + %i = %i", (a, b, sum) => {
	expect((a as number) + (b as number)).toBe(sum);
});

test.each([{ name: "ada", age: 36 }])("named row $name", (row) => {
	expect((row as { name: string }).name).toBe("ada");
});

test(
	"options object carries a timeout",
	() => {
		expect(1).toBe(1);
	},
	{ timeout: 2000 },
);

test(
	"retry re-runs a flaky body",
	() => {
		attempts += 1;
		if (attempts < 2) throw new Error("flaky");
		expect(attempts).toBe(2);
	},
	{ retry: 2 },
);

let attempts = 0;

test("onTestFinished runs after the body", () => {
	onTestFinished(() => {
		teardownRan = true;
	});
	expect(teardownRan).toBeFalse();
});

let teardownRan = false;

test("previous teardown ran", () => {
	expect(teardownRan).toBeTrue();
});

describe.skip("skipped suite", () => {
	test("inside skipped suite", () => {
		throw new Error("must not run");
	});
});

describe.each([["a"], ["b"]])("suite for %s", (letter) => {
	test("row is bound", () => {
		expect(["a", "b"]).toContain(letter);
	});
});
