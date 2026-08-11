import { describe, expect, test } from "bun:test";
import { SourceMap } from "./source-map";
import {
	formatStackFrames,
	parseFrame,
	parseStackFrames,
	remapSerializedError,
	remapStack,
} from "./stack-map";

const PAGE_URL = "data:text/html;charset=utf-8,%3C!doctype%20html%3E";

/**
 * Generated line 1 maps to `user.ts` 1:1 and, from column 4, to `internal.ts`
 * 2:1. The bundle starts on document line 10, so a frame at document line 10
 * is bundle line 1.
 */
const MAP = SourceMap.from({
	raw: {
		version: 3,
		sources: ["user.ts", "internal.ts"],
		mappings: "AAAA,ICCA",
	},
	root: "/project",
});
const BUNDLE_START_LINE = 10;

describe("parseFrame", () => {
	test("reads the WebKit form", () => {
		expect(parseFrame(`fail@${PAGE_URL}:112:27`)).toEqual({
			functionName: "fail",
			file: PAGE_URL,
			line: 112,
			column: 27,
		});
	});

	test("reads an anonymous WebKit frame", () => {
		expect(parseFrame(`@${PAGE_URL}:598:21`)).toEqual({
			file: PAGE_URL,
			line: 598,
			column: 21,
		});
	});

	test("reads the V8 forms", () => {
		expect(parseFrame(`    at fail (${PAGE_URL}:112:27)`)).toEqual({
			functionName: "fail",
			file: PAGE_URL,
			line: 112,
			column: 27,
		});
		expect(parseFrame(`    at ${PAGE_URL}:112:27`)).toEqual({
			file: PAGE_URL,
			line: 112,
			column: 27,
		});
		expect(parseFrame(`    at async run (${PAGE_URL}:1:2)`)?.functionName).toBe(
			"run",
		);
	});

	test("ignores lines that are not frames", () => {
		expect(parseFrame("AssertionError: expected 1 to be 2")).toBeUndefined();
		expect(parseFrame("global code@[native code]")).toBeUndefined();
	});
});

describe("remapStack", () => {
	const stack = [
		`check@${PAGE_URL}:10:5`,
		`@${PAGE_URL}:10:1`,
		"promiseReactionJob@[native code]",
	].join("\n");

	test("rewrites frames to original positions in V8 form", () => {
		const out = remapStack({ stack, map: MAP, bundleStartLine: 10 });
		expect(out).toBe(
			[
				"    at check (/project/internal.ts:2:1)",
				"    at /project/user.ts:1:1",
			].join("\n"),
		);
	});

	test("adds the header when one is given", () => {
		const out = remapStack({
			stack,
			map: MAP,
			bundleStartLine: BUNDLE_START_LINE,
			header: "AssertionError: nope",
		});
		expect(out.split("\n")[0]).toBe("AssertionError: nope");
	});

	test("drops hidden frames but keeps the user's", () => {
		const out = remapStack({
			stack,
			map: MAP,
			bundleStartLine: BUNDLE_START_LINE,
			hidePrefixes: ["/project/internal.ts"],
		});
		expect(out).toBe("    at /project/user.ts:1:1");
	});

	test("keeps every frame when hiding would leave none", () => {
		const out = remapStack({
			stack,
			map: MAP,
			bundleStartLine: BUNDLE_START_LINE,
			hidePrefixes: ["/project/"],
		});
		expect(out).toContain("/project/internal.ts:2:1");
		expect(out).toContain("/project/user.ts:1:1");
	});

	test("returns the original stack when nothing maps", () => {
		const unmappable = "at [native code]";
		expect(
			remapStack({
				stack: unmappable,
				map: MAP,
				bundleStartLine: BUNDLE_START_LINE,
			}),
		).toBe(unmappable);
	});
});

describe("remapSerializedError", () => {
	test("maps the error and its cause", () => {
		const mapped = remapSerializedError({
			error: {
				name: "AssertionError",
				message: "expected 1 to be 2",
				stack: `@${PAGE_URL}:10:1`,
				cause: {
					name: "Error",
					message: "root cause",
					stack: `check@${PAGE_URL}:10:5`,
				},
			},
			map: MAP,
			bundleStartLine: BUNDLE_START_LINE,
		});
		expect(mapped.stack).toBe(
			[
				"AssertionError: expected 1 to be 2",
				"    at /project/user.ts:1:1",
			].join("\n"),
		);
		expect(mapped.cause?.stack).toBe(
			["Error: root cause", "    at check (/project/internal.ts:2:1)"].join(
				"\n",
			),
		);
	});

	test("leaves an error without a stack untouched", () => {
		const error = { name: "Error", message: "no stack" };
		expect(
			remapSerializedError({
				error,
				map: MAP,
				bundleStartLine: BUNDLE_START_LINE,
			}),
		).toEqual(error);
	});
});

describe("parseStackFrames and formatStackFrames", () => {
	test("round-trip a stack through frames", () => {
		const frames = parseStackFrames(
			["Error: boom", "    at run (/a.ts:1:2)", "    at /b.ts:3:4"].join("\n"),
		);
		expect(frames).toHaveLength(2);
		expect(formatStackFrames(frames)).toBe(
			["    at run (/a.ts:1:2)", "    at /b.ts:3:4"].join("\n"),
		);
	});
});
