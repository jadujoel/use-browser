import { describe, expect, test } from "bun:test";
import {
	formatSnapshotFile,
	parseSnapshotFile,
	readSnapshots,
	snapshotPathFor,
	writeSnapshots,
} from "./snapshot-file";

describe("snapshot files", () => {
	test("snapshotPathFor puts the file beside the test in __snapshots__", () => {
		expect(snapshotPathFor("/a/b/foo.test.ts")).toBe(
			"/a/b/__snapshots__/foo.test.ts.snap",
		);
		expect(snapshotPathFor("foo.test.ts")).toBe(
			"./__snapshots__/foo.test.ts.snap",
		);
	});

	test("format and parse round-trip, including awkward characters", () => {
		const snapshots = {
			"plain 1": '{\n  "a": 1,\n}',
			"with `backticks` 1": `value with \` and \\ and $\{x}`,
			"multi line 2": "line one\nline two",
		};
		const parsed = parseSnapshotFile(formatSnapshotFile(snapshots));
		expect(parsed).toEqual(snapshots);
	});

	test("format sorts keys so the file stays stable", () => {
		const text = formatSnapshotFile({ b: "2", a: "1" });
		expect(text.indexOf("exports[`a`]")).toBeLessThan(
			text.indexOf("exports[`b`]"),
		);
	});

	test("write then read returns the same snapshots", async () => {
		const dir = `${import.meta.dir}/../test-results/snapshot-file-test`;
		const userFile = `${dir}/example.test.ts`;
		const snapshots = { "example 1": '"hello"' };
		const existing = Bun.file(snapshotPathFor(userFile));
		if (await existing.exists()) await existing.delete();

		const written = await writeSnapshots(userFile, snapshots);
		expect(written).toBe(snapshotPathFor(userFile));
		expect(await readSnapshots(userFile)).toEqual(snapshots);

		// Writing the same content again is a no-op.
		expect(await writeSnapshots(userFile, snapshots)).toBeUndefined();
	});

	test("reading a missing file yields no snapshots", async () => {
		expect(await readSnapshots("/nowhere/none.test.ts")).toEqual({});
	});
});
