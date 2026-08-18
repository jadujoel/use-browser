import { afterEach, describe, expect, test } from "bun:test";
import { ENV } from "./constants";
import {
	DEFAULT_SCREENSHOT_DIR,
	resolveScreenshotDir,
	ScreenshotNamer,
	slugify,
} from "./screenshot";

describe("slugify", () => {
	test("keeps the file name and drops the extension", () => {
		expect(slugify("/abs/path/my-component.test.ts")).toBe("my_component_test");
	});

	test("falls back to a usable name when nothing survives", () => {
		expect(slugify("/abs/path/---.ts")).toBe("test");
	});
});

describe("ScreenshotNamer", () => {
	const namer = (): ScreenshotNamer =>
		ScreenshotNamer.from({ userFile: "/abs/path/counter.test.ts", dir: "out" });

	test("an auto name carries the file, the test, and a counter", () => {
		expect(namer().next({ testName: "renders the empty state" })).toBe(
			"out/counter_test-renders_the_empty_state-1.png",
		);
	});

	test("repeated auto calls in one test never collide", () => {
		const n = namer();
		expect(n.next({ testName: "a" })).toBe("out/counter_test-a-1.png");
		expect(n.next({ testName: "a" })).toBe("out/counter_test-a-2.png");
		expect(n.next({ testName: "b" })).toBe("out/counter_test-b-1.png");
	});

	test("an auto name outside a test uses the file alone", () => {
		expect(namer().next()).toBe("out/counter_test-1.png");
	});

	test("an explicit name is used as given, then counted", () => {
		const n = namer();
		expect(n.next({ name: "hero" })).toBe("out/hero.png");
		expect(n.next({ name: "hero" })).toBe("out/hero-2.png");
	});

	test("an explicit name cannot escape the directory", () => {
		expect(namer().next({ name: "../../etc/passwd" })).toBe("out/passwd.png");
	});

	test("the format picks the extension", () => {
		const n = namer();
		expect(n.next({ name: "a", format: "jpeg" })).toBe("out/a.jpg");
		expect(n.next({ name: "b", format: "webp" })).toBe("out/b.webp");
	});
});

describe("resolveScreenshotDir", () => {
	const previous = process.env[ENV.SCREENSHOTS_DIR];

	afterEach(() => {
		if (previous === undefined) delete process.env[ENV.SCREENSHOTS_DIR];
		else process.env[ENV.SCREENSHOTS_DIR] = previous;
	});

	test("an explicit directory wins", () => {
		process.env[ENV.SCREENSHOTS_DIR] = "from-env";
		expect(resolveScreenshotDir("explicit")).toBe("explicit");
	});

	test("the environment is the next choice", () => {
		process.env[ENV.SCREENSHOTS_DIR] = "from-env";
		expect(resolveScreenshotDir()).toBe("from-env");
	});

	test("neither set falls back to test-results", () => {
		delete process.env[ENV.SCREENSHOTS_DIR];
		expect(resolveScreenshotDir()).toBe(DEFAULT_SCREENSHOT_DIR);
	});
});
