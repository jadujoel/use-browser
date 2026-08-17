import { safeStringify } from "./safe-stringify";

/**
 * `.each(table)` support shared by `test.each` and `describe.each`.
 *
 * A row that is an array becomes one argument per element, matching Jest. Any
 * other row is passed through as a single argument.
 */
export const rowArguments = (row: unknown): readonly unknown[] =>
	Array.isArray(row) ? row : [row];

const printfValue = (token: string, value: unknown): string => {
	switch (token) {
		case "%s":
			return typeof value === "string" ? value : safeStringify(value);
		case "%d":
		case "%f":
			return String(Number(value));
		case "%i":
			return String(Math.trunc(Number(value)));
		case "%j":
		case "%o":
		case "%O":
		case "%p":
			return safeStringify(value);
		default:
			return safeStringify(value);
	}
};

const substitutePrintf = (
	label: string,
	args: readonly unknown[],
	index: number,
): string => {
	let cursor = 0;
	return label.replace(/%[sdifjoOp#%]/g, (token) => {
		if (token === "%%") return "%";
		if (token === "%#") return String(index);
		const value = args[cursor];
		cursor += 1;
		return printfValue(token, value);
	});
};

const substituteNamed = (label: string, row: unknown): string => {
	if (typeof row !== "object" || row === null || Array.isArray(row)) {
		return label;
	}
	const record = row as Record<string, unknown>;
	return label.replace(/\$([a-zA-Z_][\w.]*)/g, (match, path: string) => {
		const segments = path.split(".");
		let current: unknown = record;
		for (const segment of segments) {
			if (typeof current !== "object" || current === null) return match;
			current = (current as Record<string, unknown>)[segment];
		}
		return typeof current === "string" ? current : safeStringify(current);
	});
};

/**
 * Fills a `.each` label. Supports `printf` tokens for array rows, `$key` for
 * object rows, and `%#` for the row index.
 */
export const formatEachName = (
	label: string,
	row: unknown,
	index: number,
): string =>
	substitutePrintf(substituteNamed(label, row), rowArguments(row), index);
