/**
 * Compile-time parity between the browser shim and the real `bun:test`.
 *
 * The editor resolves `import { expect } from "bun:test"` to `bun-types`, not
 * to this shim, so a matcher the shim forgets is accepted by the compiler and
 * only crashes at run time. These assertions close that gap: `bun run
 * typecheck` fails, and the error names every missing member.
 *
 * This module is types only. It contributes no runtime code to the page.
 */
import type {
	AsymmetricMatchersBuiltin,
	Expect,
	MatchersBuiltin,
} from "bun:test";
import type { AssembledMatchers } from "./expect";

/** Members the matcher object provides through getters rather than the table. */
type ChainKeys = "not" | "resolves" | "rejects";

/**
 * Matchers `bun:test` declares that the shim does not implement.
 * Keep this at `never`.
 */
export type UnimplementedMatchers = Exclude<
	keyof MatchersBuiltin<unknown>,
	keyof AssembledMatchers | ChainKeys
>;

/**
 * Deliberate exceptions. Every entry needs a reason here and an entry in the
 * README's support table.
 *
 * Nothing is excepted today: the inline snapshot matchers exist and throw a
 * message naming the limitation, which is enough to satisfy the name check.
 */
export type AcceptedMatcherGaps = never;

type MissingMatchers = Exclude<UnimplementedMatchers, AcceptedMatcherGaps>;

/**
 * Fails to compile while a matcher is missing. The error prints the offending
 * names as the type of the second tuple member.
 */
export type MatcherParity = [MissingMatchers] extends [never]
	? true
	: ["missing matchers", MissingMatchers];

const matcherParity: MatcherParity = true;

/**
 * Signature compatibility for the matchers both sides declare. Names alone are
 * not enough — a matcher taking the wrong arguments is just as broken.
 */
type SharedMatcherKeys = Extract<
	keyof AssembledMatchers,
	keyof MatchersBuiltin<unknown>
>;

export type MatcherSignatureParity =
	AssembledMatchers extends Pick<MatchersBuiltin<unknown>, SharedMatcherKeys>
		? true
		: ["incompatible matcher signatures", SharedMatcherKeys];

const matcherSignatureParity: MatcherSignatureParity = true;

/** Asymmetric matchers (`expect.any`, `expect.objectContaining`, ...). */
export type UnimplementedAsymmetric = Exclude<
	keyof AsymmetricMatchersBuiltin,
	keyof Expect
>;

export type AsymmetricParity = [UnimplementedAsymmetric] extends [never]
	? true
	: ["missing asymmetric matchers", UnimplementedAsymmetric];

const asymmetricParity: AsymmetricParity = true;

/** The module surface: every value `bun:test` exports must exist in the shim. */
export type UnimplementedExports = Exclude<
	keyof typeof import("bun:test"),
	keyof typeof import("./shim")
>;

export type ModuleParity = [UnimplementedExports] extends [never]
	? true
	: ["missing module exports", UnimplementedExports];

const moduleParity: ModuleParity = true;

/** Referencing the assertions keeps `noUnusedLocals` satisfied. */
export const PARITY = {
	matcherParity,
	matcherSignatureParity,
	asymmetricParity,
	moduleParity,
} as const;
