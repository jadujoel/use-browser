import { describe, expect, test } from "bun:test";
import { SourceMap } from "./source-map";

/**
 * Hand-written mappings, one segment group per generated line:
 *
 *   line 1: column 0 → a.ts 1:1, column 4 → a.ts 2:1
 *   line 2: no mappings (generated helper code)
 *   line 3: column 4 → a.ts 4:1
 */
const MAPPINGS = "AAAA,IACA;;IAEA";

const mapFrom = (root: string): SourceMap =>
	SourceMap.from({
		raw: { version: 3, sources: ["a.ts"], mappings: MAPPINGS },
		root,
	});

describe("SourceMap", () => {
	test("resolves relative sources against the root", () => {
		const position = mapFrom("/project").originalPositionFor({
			line: 1,
			column: 1,
		});
		expect(position).toEqual({ source: "/project/a.ts", line: 1, column: 1 });
	});

	test("keeps absolute sources as they are", () => {
		const map = SourceMap.from({
			raw: { version: 3, sources: ["/elsewhere/a.ts"], mappings: MAPPINGS },
			root: "/project",
		});
		expect(map.originalPositionFor({ line: 1, column: 1 })?.source).toBe(
			"/elsewhere/a.ts",
		);
	});

	test("picks the last segment at or before the column", () => {
		const map = mapFrom("/project");
		expect(map.originalPositionFor({ line: 1, column: 5 })?.line).toBe(2);
		// Past the last segment, the last segment still owns the position.
		expect(map.originalPositionFor({ line: 1, column: 40 })?.line).toBe(2);
		// Before the first segment, the line's first segment owns it.
		expect(map.originalPositionFor({ line: 3, column: 1 })?.line).toBe(4);
	});

	test("returns undefined for a generated line with no mappings", () => {
		expect(
			mapFrom("/project").originalPositionFor({ line: 2, column: 1 }),
		).toBeUndefined();
	});

	test("returns undefined past the end of the mappings", () => {
		expect(
			mapFrom("/project").originalPositionFor({ line: 99, column: 1 }),
		).toBeUndefined();
	});

	test("fromJson rejects malformed input instead of throwing", () => {
		expect(SourceMap.fromJson({ json: "not json" })).toBeUndefined();
		expect(SourceMap.fromJson({ json: '{"version":3}' })).toBeUndefined();
	});

	test("fromJson reads a well-formed map", () => {
		const json = JSON.stringify({
			version: 3,
			sources: ["a.ts"],
			mappings: MAPPINGS,
		});
		const map = SourceMap.fromJson({ json, root: "/project" });
		expect(map?.originalPositionFor({ line: 1, column: 1 })).toEqual({
			source: "/project/a.ts",
			line: 1,
			column: 1,
		});
	});
});
