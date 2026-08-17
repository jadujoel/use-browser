import { ENV } from "./constants";

/**
 * Host side of snapshot support. The page compares snapshots in memory; this
 * module reads the `.snap` file before the run and writes it back after.
 */

const HEADER = "// Bun Snapshot v1, https://goo.gl/fbAQLP\n\n" as const;

/** `dir/foo.test.ts` becomes `dir/__snapshots__/foo.test.ts.snap`. */
export const snapshotPathFor = (userFile: string): string => {
	const slash = userFile.lastIndexOf("/");
	const dir = slash === -1 ? "." : userFile.slice(0, slash);
	const base = slash === -1 ? userFile : userFile.slice(slash + 1);
	return `${dir}/__snapshots__/${base}.snap`;
};

const decodeSnapshot = (raw: string): string =>
	raw.replace(/\\([`$\\])/g, "$1");

const encodeSnapshot = (raw: string): string =>
	raw.replace(/([`\\])/g, "\\$1").replace(/\$\{/g, "\\${");

const ENTRY = /exports\[`((?:[^`\\]|\\.)*)`\]\s*=\s*`((?:[^`\\]|\\.)*)`;/g;

/** Parses the `exports[...] = ...` entries of a `.snap` file. */
export const parseSnapshotFile = (source: string): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const match of source.matchAll(ENTRY)) {
		const key = decodeSnapshot(match[1] ?? "");
		const value = decodeSnapshot(match[2] ?? "");
		// Values are written wrapped in newlines for readability.
		out[key] = value.replace(/^\n/, "").replace(/\n$/, "");
	}
	return out;
};

export const formatSnapshotFile = (
	snapshots: Record<string, string>,
): string => {
	const keys = Object.keys(snapshots).sort();
	const body = keys
		.map(
			(key) =>
				`exports[\`${encodeSnapshot(key)}\`] = \`\n${encodeSnapshot(snapshots[key] ?? "")}\n\`;\n`,
		)
		.join("\n");
	return `${HEADER}${body}`;
};

/** True when the host process was asked to rewrite snapshots. */
export const isSnapshotUpdateRun = (): boolean => {
	if (process.env[ENV.UPDATE_SNAPSHOTS] === "1") return true;
	return (
		process.argv.includes("--update-snapshots") || process.argv.includes("-u")
	);
};

export const readSnapshots = async (
	userFile: string,
): Promise<Record<string, string>> => {
	const path = snapshotPathFor(userFile);
	const file = Bun.file(path);
	if (!(await file.exists())) return {};
	return parseSnapshotFile(await file.text());
};

/**
 * Writes the file when the content changed. Returns the path when it wrote.
 */
export const writeSnapshots = async (
	userFile: string,
	snapshots: Record<string, string>,
): Promise<string | undefined> => {
	const path = snapshotPathFor(userFile);
	const next = formatSnapshotFile(snapshots);
	const file = Bun.file(path);
	if (await file.exists()) {
		const current = await file.text();
		if (current === next) return undefined;
	} else if (Object.keys(snapshots).length === 0) {
		return undefined;
	}
	await Bun.write(path, next);
	return path;
};
