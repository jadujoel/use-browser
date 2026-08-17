import {
	type AsymmetricMatcher,
	isAsymmetricMatcher,
	setAsymmetricEquals,
} from "./expect/asymmetric";

/**
 * `loose` backs `toEqual`: `undefined` properties are ignored and the
 * prototype is not compared.
 *
 * `strict` backs `toStrictEqual`: `undefined` properties count, array holes
 * count, and both values must share a prototype.
 *
 * `subset` backs `toMatchObject`: only the keys present in the expected value
 * are compared, recursively.
 */
export type EqualityMode = "loose" | "strict" | "subset";

const isObject = (v: unknown): v is Record<PropertyKey, unknown> =>
	typeof v === "object" && v !== null;

/**
 * DOM nodes expose the whole document through their properties, so a generic
 * property walk would recurse into unrelated parts of the page. The DOM has a
 * native structural comparison — use it.
 */
const isNode = (v: unknown): v is Node =>
	typeof Node !== "undefined" && v instanceof Node;

const isTypedArray = (v: unknown): v is ArrayBufferView =>
	ArrayBuffer.isView(v) && !(v instanceof DataView);

const bytesOf = (v: ArrayBufferView): Uint8Array =>
	new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

const sameBytes = (a: ArrayBufferView, b: ArrayBufferView): boolean => {
	if (a.byteLength !== b.byteLength) return false;
	const x = bytesOf(a);
	const y = bytesOf(b);
	for (let i = 0; i < x.length; i++) {
		if (x[i] !== y[i]) return false;
	}
	return true;
};

const definedKeys = (
	value: Record<PropertyKey, unknown>,
	mode: EqualityMode,
): PropertyKey[] => {
	const keys = Reflect.ownKeys(value).filter((k) => {
		const desc = Object.getOwnPropertyDescriptor(value, k);
		return desc?.enumerable === true;
	});
	if (mode === "strict") return keys;
	return keys.filter((k) => value[k] !== undefined);
};

interface Visited {
	readonly left: object[];
	readonly right: object[];
}

const seenPair = (visited: Visited, a: object, b: object): boolean => {
	for (let i = 0; i < visited.left.length; i++) {
		if (visited.left[i] === a && visited.right[i] === b) return true;
	}
	return false;
};

const compare = (
	a: unknown,
	b: unknown,
	mode: EqualityMode,
	visited: Visited,
): boolean => {
	// Asymmetric matchers win on either side, at any depth.
	if (isAsymmetricMatcher(b)) return (b as AsymmetricMatcher).match(a);
	if (isAsymmetricMatcher(a)) return (a as AsymmetricMatcher).match(b);

	if (Object.is(a, b)) return true;

	if (typeof a !== typeof b) return false;
	if (!isObject(a) || !isObject(b)) return false;

	if (seenPair(visited, a, b)) return true;
	visited.left.push(a);
	visited.right.push(b);
	try {
		return compareObjects(a, b, mode, visited);
	} finally {
		visited.left.pop();
		visited.right.pop();
	}
};

const compareObjects = (
	a: Record<PropertyKey, unknown>,
	b: Record<PropertyKey, unknown>,
	mode: EqualityMode,
	visited: Visited,
): boolean => {
	if (isNode(a) || isNode(b)) {
		if (!isNode(a) || !isNode(b)) return false;
		return mode === "strict" ? a === b : a.isEqualNode(b);
	}

	if (a instanceof Date || b instanceof Date) {
		if (!(a instanceof Date) || !(b instanceof Date)) return false;
		return Object.is(a.getTime(), b.getTime());
	}

	if (a instanceof RegExp || b instanceof RegExp) {
		if (!(a instanceof RegExp) || !(b instanceof RegExp)) return false;
		return a.source === b.source && a.flags === b.flags;
	}

	if (a instanceof Error || b instanceof Error) {
		if (!(a instanceof Error) || !(b instanceof Error)) return false;
		return a.name === b.name && a.message === b.message;
	}

	if (isTypedArray(a) || isTypedArray(b)) {
		if (!isTypedArray(a) || !isTypedArray(b)) return false;
		if (a.constructor !== b.constructor) return false;
		return sameBytes(a, b);
	}

	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b)) return false;
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (mode === "strict" && i in a !== i in b) return false;
			if (!compare(a[i], b[i], mode, visited)) return false;
		}
		return true;
	}

	if (a instanceof Map || b instanceof Map) {
		if (!(a instanceof Map) || !(b instanceof Map)) return false;
		if (a.size !== b.size) return false;
		for (const [k, v] of a) {
			if (!b.has(k)) return false;
			if (!compare(v, b.get(k), mode, visited)) return false;
		}
		return true;
	}

	if (a instanceof Set || b instanceof Set) {
		if (!(a instanceof Set) || !(b instanceof Set)) return false;
		if (a.size !== b.size) return false;
		for (const v of a) {
			if (b.has(v)) continue;
			let found = false;
			for (const w of b) {
				if (compare(v, w, mode, visited)) {
					found = true;
					break;
				}
			}
			if (!found) return false;
		}
		return true;
	}

	if (
		mode === "strict" &&
		Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)
	)
		return false;

	if (mode === "subset") {
		for (const key of definedKeys(b, "loose")) {
			if (!(key in a)) return false;
			if (!compare(a[key], b[key], "subset", visited)) return false;
		}
		return true;
	}

	const ka = definedKeys(a, mode);
	const kb = definedKeys(b, mode);
	if (ka.length !== kb.length) return false;
	for (const key of ka) {
		if (!Object.hasOwn(b, key)) return false;
		if (!compare(a[key], b[key], mode, visited)) return false;
	}
	return true;
};

/**
 * Structural comparison shared by every matcher. Handles primitives, arrays,
 * plain objects, class instances, `Date`, `RegExp`, `Error`, `Map`, `Set`,
 * typed arrays, DOM nodes, circular references, and asymmetric matchers.
 * Functions compare by reference. NaN equals NaN.
 */
export const equals = (
	a: unknown,
	b: unknown,
	mode: EqualityMode = "loose",
): boolean => compare(a, b, mode, { left: [], right: [] });

/** Structural equality used by `expect(...).toEqual(...)`. */
export const deepEqual = (a: unknown, b: unknown): boolean =>
	equals(a, b, "loose");

// Container matchers (`arrayContaining`, `objectContaining`) compare their
// samples with the same core. Wiring it here keeps the modules acyclic.
setAsymmetricEquals(deepEqual);
