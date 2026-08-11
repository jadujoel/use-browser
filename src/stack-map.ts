import type { SourceMap } from "./source-map";
import type { SerializedError } from "./types";

/**
 * Rewrites browser stack traces so they name the user's source file.
 *
 * A frame produced in the WebView points into the bundle, which the page
 * carries as one giant `data:text/html` URL. Unmapped, a single frame prints
 * hundreds of kilobytes of percent-encoded HTML and no usable location. This
 * module parses those frames, maps them back through the bundle's source map,
 * and re-emits them in V8 form — the shape `bun test` parses to draw its code
 * frame.
 */

export interface StackFrame {
	readonly functionName?: string;
	readonly file: string;
	readonly line: number;
	readonly column: number;
}

export interface RemapStackOptions {
	readonly stack: string;
	readonly map: SourceMap;
	/** 1-based line of the containing document that the bundle starts on. */
	readonly bundleStartLine: number;
	/** First line of the rewritten stack, e.g. `AssertionError: expected …`. */
	readonly header?: string;
	/**
	 * Absolute path prefixes whose frames are dropped, so harness internals do
	 * not bury the user's own frame. Ignored when every frame would be dropped.
	 */
	readonly hidePrefixes?: readonly string[];
}

export interface RemapSerializedErrorOptions {
	readonly error: SerializedError;
	readonly map: SourceMap;
	readonly bundleStartLine: number;
	readonly hidePrefixes?: readonly string[];
}

// `    at fn (file:1:2)`, `    at file:1:2`, `    at async fn (file:1:2)`
const V8_FRAME = /^\s*at\s+(?:async\s+)?(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/;
// `fn@file:1:2`, `@file:1:2` — WebKit, which is the default backend on macOS.
const WEBKIT_FRAME = /^(.*?)@(.+?):(\d+):(\d+)$/;

export const parseFrame = (line: string): StackFrame | undefined => {
	const match = V8_FRAME.exec(line) ?? WEBKIT_FRAME.exec(line);
	if (match === null) return undefined;
	const [, functionName, file, lineText, columnText] = match;
	if (
		file === undefined ||
		lineText === undefined ||
		columnText === undefined
	) {
		return undefined;
	}
	const parsedLine = Number(lineText);
	const parsedColumn = Number(columnText);
	if (!Number.isFinite(parsedLine) || !Number.isFinite(parsedColumn)) {
		return undefined;
	}
	const name = functionName?.trim();
	const frame = { file, line: parsedLine, column: parsedColumn };
	return name === undefined || name === ""
		? frame
		: { functionName: name, ...frame };
};

/** Parses every frame a stack string carries, skipping lines that are not frames. */
export const parseStackFrames = (stack: string): StackFrame[] => {
	const frames: StackFrame[] = [];
	for (const line of stack.split("\n")) {
		const frame = parseFrame(line);
		if (frame !== undefined) frames.push(frame);
	}
	return frames;
};

const formatFrame = (frame: StackFrame): string => {
	const at = `${frame.file}:${frame.line}:${frame.column}`;
	return frame.functionName === undefined
		? `    at ${at}`
		: `    at ${frame.functionName} (${at})`;
};

/** Renders frames as the `    at fn (file:line:column)` lines of a stack. */
export const formatStackFrames = (frames: readonly StackFrame[]): string =>
	frames.map(formatFrame).join("\n");

const isHidden = (file: string, prefixes: readonly string[]): boolean =>
	prefixes.some((prefix) => file.startsWith(prefix));

/**
 * Returns the mapped stack, or the original text when no frame could be
 * mapped — a stack from engine internals, for example, is better kept whole
 * than replaced by an empty one.
 */
export const remapStack = (options: RemapStackOptions): string => {
	const hidePrefixes = options.hidePrefixes ?? [];
	const mapped: StackFrame[] = [];
	const visible: StackFrame[] = [];

	for (const line of options.stack.split("\n")) {
		const frame = parseFrame(line);
		if (frame === undefined) continue;
		const original = options.map.originalPositionFor({
			line: frame.line - options.bundleStartLine + 1,
			column: frame.column,
		});
		if (original === undefined) continue;
		const next: StackFrame =
			frame.functionName === undefined
				? {
						file: original.source,
						line: original.line,
						column: original.column,
					}
				: {
						functionName: frame.functionName,
						file: original.source,
						line: original.line,
						column: original.column,
					};
		mapped.push(next);
		if (!isHidden(original.source, hidePrefixes)) visible.push(next);
	}

	if (mapped.length === 0) return options.stack;
	const kept = visible.length > 0 ? visible : mapped;
	const lines = kept.map(formatFrame);
	return options.header === undefined
		? lines.join("\n")
		: [options.header, ...lines].join("\n");
};

/**
 * Applies `remapStack` to an error and every `cause` it carries. Errors
 * without a stack pass through untouched.
 */
export const remapSerializedError = (
	options: RemapSerializedErrorOptions,
): SerializedError => {
	const { error } = options;
	const cause =
		error.cause === undefined
			? undefined
			: remapSerializedError({ ...options, error: error.cause });

	if (error.stack === undefined) {
		return cause === undefined ? error : { ...error, cause };
	}

	const remapOptions: RemapStackOptions = {
		stack: error.stack,
		map: options.map,
		bundleStartLine: options.bundleStartLine,
		header: `${error.name}: ${error.message}`,
		...(options.hidePrefixes === undefined
			? {}
			: { hidePrefixes: options.hidePrefixes }),
	};
	const stack = remapStack(remapOptions);
	return cause === undefined ? { ...error, stack } : { ...error, stack, cause };
};
