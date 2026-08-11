import { isAbsolute, resolve } from "node:path";

/**
 * Minimal source-map V3 reader.
 *
 * The bundle that runs in the WebView is one generated file, so browser stack
 * frames carry generated line and column numbers. To point a failing test at
 * the line the user actually wrote, the host decodes the map Bun.build emits
 * and looks each frame up. Only `originalPositionFor` is needed, so the
 * decoder skips names, indexed maps, and generated-position lookups.
 */

export interface RawSourceMap {
	readonly version: number;
	readonly sources: readonly (string | null)[];
	readonly mappings: string;
	readonly sourceRoot?: string;
}

export interface OriginalPosition {
	/** Absolute path of the original file. */
	readonly source: string;
	/** 1-based line in the original file. */
	readonly line: number;
	/** 1-based column in the original file. */
	readonly column: number;
}

export interface GeneratedPosition {
	/** 1-based line in the generated file. */
	readonly line: number;
	/** 1-based column in the generated file. */
	readonly column: number;
}

export interface SourceMapFromOptions {
	readonly raw: RawSourceMap;
	/**
	 * Directory that relative `sources` entries resolve against. Bun.build
	 * writes them relative to the process working directory, which is the
	 * default.
	 */
	readonly root?: string;
}

export interface SourceMapFromJsonOptions {
	readonly json: string;
	readonly root?: string;
}

/** `[generatedColumn, sourceIndex, sourceLine, sourceColumn]`, all 0-based. */
type Segment = readonly [number, number, number, number];

const BASE64 =
	"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const BASE64_VALUES: ReadonlyMap<string, number> = new Map(
	[...BASE64].map((c, i) => [c, i]),
);

const VLQ_CONTINUATION = 32;
const VLQ_VALUE_MASK = 31;

/** Decodes one comma-free segment of base64 VLQ into its signed fields. */
const decodeVlq = (segment: string): number[] => {
	const out: number[] = [];
	let value = 0;
	let shift = 0;
	for (const char of segment) {
		const digit = BASE64_VALUES.get(char);
		if (digit === undefined) return out;
		value += (digit & VLQ_VALUE_MASK) << shift;
		if ((digit & VLQ_CONTINUATION) !== 0) {
			shift += 5;
			continue;
		}
		const negative = (value & 1) === 1;
		const magnitude = value >>> 1;
		out.push(negative ? -magnitude : magnitude);
		value = 0;
		shift = 0;
	}
	return out;
};

const decodeMappings = (mappings: string): Segment[][] => {
	const rows: Segment[][] = [];
	let sourceIndex = 0;
	let sourceLine = 0;
	let sourceColumn = 0;
	for (const line of mappings.split(";")) {
		const row: Segment[] = [];
		let generatedColumn = 0;
		if (line !== "") {
			for (const raw of line.split(",")) {
				const fields = decodeVlq(raw);
				const [dGeneratedColumn, dSourceIndex, dSourceLine, dSourceColumn] =
					fields;
				if (dGeneratedColumn === undefined) continue;
				generatedColumn += dGeneratedColumn;
				// A 1-field segment marks generated code with no original position.
				if (
					dSourceIndex === undefined ||
					dSourceLine === undefined ||
					dSourceColumn === undefined
				) {
					continue;
				}
				sourceIndex += dSourceIndex;
				sourceLine += dSourceLine;
				sourceColumn += dSourceColumn;
				row.push([generatedColumn, sourceIndex, sourceLine, sourceColumn]);
			}
		}
		rows.push(row);
	}
	return rows;
};

const isRawSourceMap = (value: unknown): value is RawSourceMap => {
	const v = value as RawSourceMap | undefined;
	return (
		typeof v === "object" &&
		v !== null &&
		typeof v.mappings === "string" &&
		Array.isArray(v.sources)
	);
};

export class SourceMap {
	private constructor(
		private readonly sources: readonly string[],
		private readonly rows: readonly (readonly Segment[])[],
	) {}

	static from(options: SourceMapFromOptions): SourceMap {
		const root = options.root ?? process.cwd();
		const prefix =
			options.raw.sourceRoot === undefined
				? root
				: resolve(root, options.raw.sourceRoot);
		const sources = options.raw.sources.map((s) => {
			if (s === null || s === "") return "";
			return isAbsolute(s) ? s : resolve(prefix, s);
		});
		return new SourceMap(sources, decodeMappings(options.raw.mappings));
	}

	/** Returns `undefined` when the text is not a usable source map. */
	static fromJson(options: SourceMapFromJsonOptions): SourceMap | undefined {
		let parsed: unknown;
		try {
			parsed = JSON.parse(options.json);
		} catch {
			return undefined;
		}
		if (!isRawSourceMap(parsed)) return undefined;
		const from: SourceMapFromOptions =
			options.root === undefined
				? { raw: parsed }
				: { raw: parsed, root: options.root };
		return SourceMap.from(from);
	}

	/**
	 * Looks up the original position of a generated one. Returns `undefined`
	 * when the generated line carries no mapping — generated helper code, for
	 * example.
	 */
	originalPositionFor(
		position: GeneratedPosition,
	): OriginalPosition | undefined {
		const row = this.rows[position.line - 1];
		if (row === undefined || row.length === 0) return undefined;

		// Greatest segment starting at or before the column, matching how a
		// generated position falls inside the span a segment opens.
		const target = position.column - 1;
		let found: Segment | undefined;
		for (const segment of row) {
			if (segment[0] > target) break;
			found = segment;
		}
		// A column before the first segment still belongs to this generated line.
		const segment = found ?? row[0];
		if (segment === undefined) return undefined;

		const source = this.sources[segment[1]];
		if (source === undefined || source === "") return undefined;
		return { source, line: segment[2] + 1, column: segment[3] + 1 };
	}
}
