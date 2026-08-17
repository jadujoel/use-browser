import { equals } from "../deep-equal";
import type { MatcherContext } from "./context";

const iterate = (value: unknown): unknown[] | undefined => {
	if (Array.isArray(value)) return value;
	if (typeof value === "string") return [...value];
	if (
		typeof value === "object" &&
		value !== null &&
		Symbol.iterator in (value as object)
	) {
		return [...(value as Iterable<unknown>)];
	}
	return undefined;
};

/**
 * Reads `actual` as an object for the key/value matchers.
 *
 * @throws {AssertionError} when `actual` is not an object.
 */
const asObject = (
	ctx: MatcherContext,
	name: string,
): Record<PropertyKey, unknown> => {
	if (typeof ctx.actual !== "object" || ctx.actual === null) {
		ctx.fail(
			name,
			ctx.actual,
			"<object>",
			`expected an object, got ${ctx.fmt(ctx.actual)}`,
		);
	}
	return ctx.actual as Record<PropertyKey, unknown>;
};

const ownKeysOf = (value: Record<PropertyKey, unknown>): PropertyKey[] =>
	Reflect.ownKeys(value);

const ownValuesOf = (value: Record<PropertyKey, unknown>): unknown[] =>
	ownKeysOf(value).map((k) => value[k]);

/**
 * Splits a property path into segments. Accepts `"a.b"`, `"a[0].b"`, and an
 * array of segments, matching Jest's `toHaveProperty`.
 */
export const parsePropertyPath = (
	keyPath: string | number | Array<string | number>,
): Array<string | number> => {
	if (Array.isArray(keyPath)) return keyPath;
	if (typeof keyPath === "number") return [keyPath];
	const segments: Array<string | number> = [];
	for (const part of keyPath.split(".")) {
		if (part === "") continue;
		const match = /^([^[\]]*)((?:\[[^[\]]*\])*)$/.exec(part);
		if (match === null) {
			segments.push(part);
			continue;
		}
		const [, head = "", brackets = ""] = match;
		if (head !== "") segments.push(head);
		for (const bracket of brackets.matchAll(/\[([^[\]]*)\]/g)) {
			const raw = bracket[1] ?? "";
			const unquoted = raw.replace(/^["']|["']$/g, "");
			segments.push(
				unquoted === raw && /^\d+$/.test(raw) ? Number(raw) : unquoted,
			);
		}
	}
	return segments;
};

interface PathLookup {
	readonly found: boolean;
	readonly value: unknown;
}

const lookupPath = (
	root: unknown,
	segments: ReadonlyArray<string | number>,
): PathLookup => {
	let current: unknown = root;
	for (const segment of segments) {
		if (current === null || current === undefined) {
			return { found: false, value: undefined };
		}
		const container = current as Record<PropertyKey, unknown>;
		if (!(segment in Object(container))) {
			return { found: false, value: undefined };
		}
		current = container[segment];
	}
	return { found: true, value: current };
};

/**
 * Containment, key, value, and property-path matchers. All of them use the
 * shared equality core, so asymmetric matchers work inside them.
 */
export const collectionMatchers = (ctx: MatcherContext) => ({
	toContain: (expected: unknown): void => {
		const passed =
			typeof ctx.actual === "string"
				? ctx.actual.includes(String(expected))
				: (iterate(ctx.actual) ?? []).some(
						(v) => Object.is(v, expected) || v === expected,
					);
		ctx.check(
			passed,
			"toContain",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain ${ctx.fmt(expected)}`,
		);
	},

	toContainEqual: (expected: unknown): void => {
		const items = iterate(ctx.actual) ?? [];
		ctx.check(
			items.some((v) => equals(v, expected, "loose")),
			"toContainEqual",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain equal ${ctx.fmt(expected)}`,
		);
	},

	toHaveLength: (length: number): void => {
		const actualLength = (ctx.actual as { length?: unknown } | null | undefined)
			?.length;
		const passed = actualLength === length;
		const ok = ctx.negated ? !passed : passed;
		if (ok) return;
		ctx.fail(
			"toHaveLength",
			actualLength,
			length,
			`expected length ${ctx.fmt(actualLength)} ${ctx.not}to be ${ctx.fmt(length)}`,
		);
	},

	toHaveProperty: (
		keyPath: string | number | Array<string | number>,
		...rest: unknown[]
	): void => {
		const segments = parsePropertyPath(keyPath);
		const lookup = lookupPath(ctx.actual, segments);
		const checksValue = rest.length > 0;
		const expectedValue = rest[0];
		const passed =
			lookup.found &&
			(!checksValue || equals(lookup.value, expectedValue, "loose"));
		ctx.check(
			passed,
			"toHaveProperty",
			checksValue ? expectedValue : segments,
			() => {
				const path = segments.join(".");
				if (!lookup.found) {
					return `expected ${ctx.fmt(ctx.actual)} ${ctx.not}to have property ${ctx.fmt(path)}`;
				}
				return (
					`expected property ${ctx.fmt(path)} ${ctx.not}to equal ` +
					`${ctx.fmt(expectedValue)}, got ${ctx.fmt(lookup.value)}`
				);
			},
		);
	},

	toContainKey: (expected: PropertyKey): void => {
		const target = asObject(ctx, "toContainKey");
		ctx.check(
			Object.hasOwn(target, expected),
			"toContainKey",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain key ${ctx.fmt(expected)}`,
		);
	},

	toContainKeys: (expected: PropertyKey[]): void => {
		const target = asObject(ctx, "toContainKeys");
		ctx.check(
			expected.every((k) => Object.hasOwn(target, k)),
			"toContainKeys",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain keys ${ctx.fmt(expected)}`,
		);
	},

	toContainAllKeys: (expected: PropertyKey[]): void => {
		const target = asObject(ctx, "toContainAllKeys");
		const keys = ownKeysOf(target);
		const passed =
			keys.length === expected.length &&
			expected.every((k) => Object.hasOwn(target, k));
		ctx.check(
			passed,
			"toContainAllKeys",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain all keys ${ctx.fmt(expected)}`,
		);
	},

	toContainAnyKeys: (expected: PropertyKey[]): void => {
		const target = asObject(ctx, "toContainAnyKeys");
		ctx.check(
			expected.some((k) => Object.hasOwn(target, k)),
			"toContainAnyKeys",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain any of keys ${ctx.fmt(expected)}`,
		);
	},

	toContainValue: (expected: unknown): void => {
		const values = ownValuesOf(asObject(ctx, "toContainValue"));
		ctx.check(
			values.some((v) => equals(v, expected, "loose")),
			"toContainValue",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain value ${ctx.fmt(expected)}`,
		);
	},

	toContainValues: (expected: unknown[]): void => {
		const values = ownValuesOf(asObject(ctx, "toContainValues"));
		ctx.check(
			expected.every((want) => values.some((v) => equals(v, want, "loose"))),
			"toContainValues",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain values ${ctx.fmt(expected)}`,
		);
	},

	toContainAllValues: (expected: unknown[]): void => {
		const values = ownValuesOf(asObject(ctx, "toContainAllValues"));
		const passed =
			values.length === expected.length &&
			expected.every((want) => values.some((v) => equals(v, want, "loose")));
		ctx.check(
			passed,
			"toContainAllValues",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain all values ${ctx.fmt(expected)}`,
		);
	},

	toContainAnyValues: (expected: unknown[]): void => {
		const values = ownValuesOf(asObject(ctx, "toContainAnyValues"));
		ctx.check(
			expected.some((want) => values.some((v) => equals(v, want, "loose"))),
			"toContainAnyValues",
			expected,
			() =>
				`expected ${ctx.fmt(ctx.actual)} ${ctx.not}to contain any of values ${ctx.fmt(expected)}`,
		);
	},
});
