import { safeStringify } from "../safe-stringify";

/**
 * Base for `expect.any`, `expect.objectContaining`, and friends. The equality
 * core consults `asymmetricMatch` at every node, so these values work nested
 * inside expected objects and inside recorded mock-call arguments.
 */
export abstract class AsymmetricMatcher {
	/** Brand used by `isAsymmetricMatcher` across bundle boundaries. */
	readonly $$typeof = "use-browser.asymmetricMatcher" as const;

	protected constructor(readonly inverse: boolean = false) {}

	/** True when `other` satisfies this matcher, honouring `inverse`. */
	match(other: unknown): boolean {
		const result = this.matches(other);
		return this.inverse ? !result : result;
	}

	protected abstract matches(other: unknown): boolean;

	abstract toString(): string;
}

export const isAsymmetricMatcher = (v: unknown): v is AsymmetricMatcher =>
	typeof v === "object" &&
	v !== null &&
	(v as { $$typeof?: unknown }).$$typeof === "use-browser.asymmetricMatcher";

type Constructor =
	| ((...args: never[]) => unknown)
	| (new (
			...a: never[]
	  ) => unknown);

/** `expect.any(Ctor)` — an instance of `Ctor`, including boxed primitives. */
export class Any extends AsymmetricMatcher {
	private constructor(private readonly ctor: Constructor) {
		super(false);
	}

	static of(ctor: Constructor): Any {
		return new Any(ctor);
	}

	protected matches(other: unknown): boolean {
		if (this.ctor === String) return typeof other === "string";
		if (this.ctor === Number) return typeof other === "number";
		if (this.ctor === Boolean) return typeof other === "boolean";
		if (this.ctor === BigInt) return typeof other === "bigint";
		if (this.ctor === Symbol) return typeof other === "symbol";
		if (this.ctor === Function) return typeof other === "function";
		if (this.ctor === Object)
			return typeof other === "object" && other !== null;
		return other instanceof (this.ctor as new (...a: never[]) => unknown);
	}

	override toString(): string {
		const name = (this.ctor as { name?: string }).name ?? "unknown";
		return `Any<${name}>`;
	}
}

/** `expect.anything()` — anything except `null` and `undefined`. */
export class Anything extends AsymmetricMatcher {
	private constructor() {
		super(false);
	}

	static create(): Anything {
		return new Anything();
	}

	protected matches(other: unknown): boolean {
		return other !== null && other !== undefined;
	}

	override toString(): string {
		return "Anything";
	}
}

/** Injected by the equality module to avoid an import cycle. */
export type EqualsFn = (a: unknown, b: unknown) => boolean;

let equalsImpl: EqualsFn = (a, b) => Object.is(a, b);

/** Wires the structural comparison into the container matchers. */
export const setAsymmetricEquals = (fn: EqualsFn): void => {
	equalsImpl = fn;
};

/** `expect.arrayContaining([...])` — every sample element appears in the array. */
export class ArrayContaining extends AsymmetricMatcher {
	private constructor(
		private readonly sample: readonly unknown[],
		inverse: boolean,
	) {
		super(inverse);
	}

	static of(sample: readonly unknown[], inverse = false): ArrayContaining {
		return new ArrayContaining(sample, inverse);
	}

	protected matches(other: unknown): boolean {
		if (!Array.isArray(other)) return false;
		return this.sample.every((want) =>
			other.some((got) => equalsImpl(got, want)),
		);
	}

	override toString(): string {
		return `ArrayContaining<${safeStringify(this.sample)}>`;
	}
}

/** `expect.objectContaining({...})` — a recursive subset of the object. */
export class ObjectContaining extends AsymmetricMatcher {
	private constructor(
		private readonly sample: Record<PropertyKey, unknown>,
		inverse: boolean,
	) {
		super(inverse);
	}

	static of(sample: object, inverse = false): ObjectContaining {
		return new ObjectContaining(
			sample as Record<PropertyKey, unknown>,
			inverse,
		);
	}

	protected matches(other: unknown): boolean {
		if (typeof other !== "object" || other === null) return false;
		const target = other as Record<PropertyKey, unknown>;
		for (const key of Reflect.ownKeys(this.sample)) {
			if (!(key in target)) return false;
			if (!equalsImpl(target[key], this.sample[key])) return false;
		}
		return true;
	}

	override toString(): string {
		return `ObjectContaining<${safeStringify(this.sample)}>`;
	}
}

/** `expect.stringContaining("...")`. */
export class StringContaining extends AsymmetricMatcher {
	private constructor(
		private readonly sample: string,
		inverse: boolean,
	) {
		super(inverse);
	}

	static of(sample: string | string, inverse = false): StringContaining {
		return new StringContaining(String(sample), inverse);
	}

	protected matches(other: unknown): boolean {
		return typeof other === "string" && other.includes(this.sample);
	}

	override toString(): string {
		return `StringContaining<${safeStringify(this.sample)}>`;
	}
}

/** `expect.stringMatching(/re/)`. */
export class StringMatching extends AsymmetricMatcher {
	private constructor(
		private readonly pattern: RegExp,
		inverse: boolean,
	) {
		super(inverse);
	}

	static of(
		pattern: string | string | RegExp,
		inverse = false,
	): StringMatching {
		return new StringMatching(
			pattern instanceof RegExp ? pattern : new RegExp(String(pattern)),
			inverse,
		);
	}

	protected matches(other: unknown): boolean {
		if (typeof other !== "string") return false;
		// A global regexp carries lastIndex between calls; reset so repeated
		// comparisons against the same matcher stay stable.
		this.pattern.lastIndex = 0;
		return this.pattern.test(other);
	}

	override toString(): string {
		return `StringMatching<${this.pattern.toString()}>`;
	}
}

/** `expect.closeTo(n, digits)` — the asymmetric form of `toBeCloseTo`. */
export class CloseTo extends AsymmetricMatcher {
	private constructor(
		private readonly target: number,
		private readonly numDigits: number,
		inverse: boolean,
	) {
		super(inverse);
	}

	static of(target: number, numDigits = 2, inverse = false): CloseTo {
		return new CloseTo(target, numDigits, inverse);
	}

	protected matches(other: unknown): boolean {
		if (typeof other !== "number") return false;
		if (!Number.isFinite(other) || !Number.isFinite(this.target)) {
			return other === this.target;
		}
		return Math.abs(other - this.target) < 10 ** -this.numDigits / 2;
	}

	override toString(): string {
		return `CloseTo<${this.target}, ${this.numDigits}>`;
	}
}

/**
 * `expect.resolvesTo.*` and `expect.rejectsTo.*`.
 *
 * The equality core is synchronous, so a promise cannot be settled while a
 * comparison is in flight. Matching one always throws with a message naming
 * the limitation instead of silently reporting a mismatch.
 */
export class UnsupportedAsync extends AsymmetricMatcher {
	private constructor(private readonly kind: "resolvesTo" | "rejectsTo") {
		super(false);
	}

	static of(kind: "resolvesTo" | "rejectsTo"): UnsupportedAsync {
		return new UnsupportedAsync(kind);
	}

	/** @throws {Error} always — the asymmetric async matchers are not supported. */
	protected matches(): never {
		throw new Error(
			`expect.${this.kind} is not supported by use-browser: matching a promise ` +
				"requires an async comparison. Await the promise and assert on the " +
				"resolved value instead.",
		);
	}

	override toString(): string {
		return `Unsupported<${this.kind}>`;
	}
}
