import { getCurrentTestName } from "./current-test";

/**
 * Snapshot support for browser tests.
 *
 * The page cannot read or write `__snapshots__/*.snap`, so the host reads the
 * file before the run and injects it as `window.__btrSnapshots`. The page
 * compares in memory, records every new or changed entry, and hands the whole
 * set back with the results. The host then writes the file.
 */

export interface SnapshotWindow {
	__btrSnapshots?: Record<string, string>;
	__btrSnapshotUpdate?: boolean;
}

const snapshotWindow = globalThis as unknown as SnapshotWindow;

/** Snapshots recorded during this page's run, keyed the Jest way. */
const recorded = new Map<string, string>();

/** Per-key counter, so repeated calls inside one test get distinct keys. */
const counters = new Map<string, number>();

const saved = (): Record<string, string> => snapshotWindow.__btrSnapshots ?? {};

export const isUpdateMode = (): boolean =>
	snapshotWindow.__btrSnapshotUpdate === true;

export const nextSnapshotKey = (hint?: string): string => {
	const base =
		hint === undefined || hint === ""
			? getCurrentTestName()
			: `${getCurrentTestName()}: ${hint}`;
	const next = (counters.get(base) ?? 0) + 1;
	counters.set(base, next);
	return `${base} ${next}`;
};

export interface SnapshotComparison {
	readonly key: string;
	/** True when no saved value existed, or the run is in update mode. */
	readonly written: boolean;
	readonly expected: string | undefined;
	readonly received: string;
}

/** Compares against the saved value, recording the received value either way. */
export const compareSnapshot = (
	key: string,
	received: string,
): SnapshotComparison => {
	const expected = saved()[key];
	if (expected === undefined || isUpdateMode()) {
		recorded.set(key, received);
		return { key, written: true, expected, received };
	}
	recorded.set(key, expected);
	return { key, written: false, expected, received };
};

/** Everything the host should persist: the saved set plus this run's changes. */
export const collectSnapshots = (): Record<string, string> => {
	const out: Record<string, string> = { ...saved() };
	for (const [key, value] of recorded) out[key] = value;
	return out;
};

const INDENT = "  ";

/** Custom formatters registered through `expect.addSnapshotSerializer`. */
export interface SnapshotSerializer {
	test(value: unknown): boolean;
	serialize?(value: unknown): string;
	print?(value: unknown): string;
}

const serializers: SnapshotSerializer[] = [];

export const addSnapshotSerializer = (serializer: SnapshotSerializer): void => {
	serializers.unshift(serializer);
};

const customSerialize = (value: unknown): string | undefined => {
	for (const serializer of serializers) {
		if (!serializer.test(value)) continue;
		const printed = serializer.serialize?.(value) ?? serializer.print?.(value);
		if (printed !== undefined) return printed;
	}
	return undefined;
};

const quote = (value: string): string => JSON.stringify(value);

const isPlainObject = (value: object): boolean => {
	const proto = Object.getPrototypeOf(value) as object | null;
	return proto === null || proto === Object.prototype;
};

/**
 * Deterministic value formatter for snapshot bodies. Stability across runs
 * matters more than matching Jest's `pretty-format` byte for byte, so the
 * output stays close to JSON with explicit markers for non-JSON values.
 */
export const serializeSnapshot = (value: unknown, depth = 0): string => {
	const pad = INDENT.repeat(depth);
	const padInner = INDENT.repeat(depth + 1);

	const custom = customSerialize(value);
	if (custom !== undefined) return custom;

	if (value === null) return "null";
	if (value === undefined) return "undefined";

	const type = typeof value;
	if (type === "string") return quote(value as string);
	if (type === "number" || type === "boolean") return String(value);
	if (type === "bigint") return `${(value as bigint).toString()}n`;
	if (type === "symbol") return (value as symbol).toString();
	if (type === "function") {
		const name = (value as { name?: string }).name ?? "";
		return `[Function ${name === "" ? "anonymous" : name}]`;
	}

	if (value instanceof Date) return `Date ${value.toISOString()}`;
	if (value instanceof RegExp) return value.toString();
	if (value instanceof Error) return `[${value.name}: ${value.message}]`;

	if (Array.isArray(value)) {
		if (value.length === 0) return "[]";
		const items = value
			.map((v) => `${padInner}${serializeSnapshot(v, depth + 1)},`)
			.join("\n");
		return `[\n${items}\n${pad}]`;
	}

	if (value instanceof Map) {
		if (value.size === 0) return "Map {}";
		const items = [...value.entries()]
			.map(
				([k, v]) =>
					`${padInner}${serializeSnapshot(k, depth + 1)} => ${serializeSnapshot(v, depth + 1)},`,
			)
			.join("\n");
		return `Map {\n${items}\n${pad}}`;
	}

	if (value instanceof Set) {
		if (value.size === 0) return "Set {}";
		const items = [...value.values()]
			.map((v) => `${padInner}${serializeSnapshot(v, depth + 1)},`)
			.join("\n");
		return `Set {\n${items}\n${pad}}`;
	}

	if (typeof Node !== "undefined" && value instanceof Element) {
		return value.outerHTML;
	}

	const object = value as Record<string, unknown>;
	const prefix = isPlainObject(object)
		? ""
		: `${(Object.getPrototypeOf(object) as { constructor?: { name?: string } } | null)?.constructor?.name ?? "Object"} `;
	const keys = Object.keys(object).sort();
	if (keys.length === 0) return `${prefix}{}`;
	const body = keys
		.map(
			(k) =>
				`${padInner}${quote(k)}: ${serializeSnapshot(object[k], depth + 1)},`,
		)
		.join("\n");
	return `${prefix}{\n${body}\n${pad}}`;
};
