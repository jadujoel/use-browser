import { equals } from "../deep-equal";
import {
	compareSnapshot,
	nextSnapshotKey,
	serializeSnapshot,
} from "../snapshots";
import type { MatcherContext } from "./context";

const INLINE_UNSUPPORTED =
	"inline snapshots are not supported by use-browser: writing one back " +
	"requires editing the source file from inside the page. Use " +
	"toMatchSnapshot() with a __snapshots__ file instead.";

/**
 * Splits the two overloads Bun accepts: `(hint?)` and `(propertyMatchers?, hint?)`.
 */
const readSnapshotArgs = (
	args: readonly unknown[],
): {
	readonly properties: object | undefined;
	readonly hint: string | undefined;
} => {
	const [first, second] = args;
	if (typeof first === "object" && first !== null) {
		return {
			properties: first,
			hint: typeof second === "string" ? second : undefined,
		};
	}
	return {
		properties: undefined,
		hint: typeof first === "string" ? first : undefined,
	};
};

const assertSnapshot = (
	ctx: MatcherContext,
	name: string,
	value: unknown,
	hint: string | undefined,
): void => {
	const key = nextSnapshotKey(hint);
	const received = serializeSnapshot(value);
	const comparison = compareSnapshot(key, received);
	if (comparison.written) return;
	if (comparison.expected === received) return;
	ctx.fail(
		name,
		received,
		comparison.expected,
		`snapshot ${ctx.fmt(key)} does not match\n` +
			`- expected\n${comparison.expected}\n` +
			`+ received\n${received}`,
	);
};

/**
 * File-backed snapshot matchers. The saved values arrive from the host on
 * `window.__btrSnapshots`, and the recorded values travel back with the run.
 */
export const snapshotMatchers = (ctx: MatcherContext) => ({
	toMatchSnapshot: (...args: unknown[]): void => {
		const { properties, hint } = readSnapshotArgs(args);
		if (properties !== undefined) {
			if (!equals(ctx.actual, properties, "subset")) {
				ctx.fail(
					"toMatchSnapshot",
					ctx.actual,
					properties,
					`expected ${ctx.fmt(ctx.actual)} to match property matchers ${ctx.fmt(properties)}`,
				);
			}
		}
		assertSnapshot(ctx, "toMatchSnapshot", ctx.actual, hint);
	},

	toThrowErrorMatchingSnapshot: (hint?: string): void => {
		if (typeof ctx.actual !== "function") {
			ctx.fail(
				"toThrowErrorMatchingSnapshot",
				ctx.actual,
				"<function>",
				`expected a function, got ${ctx.fmt(ctx.actual)}`,
			);
		}
		let thrown: unknown;
		let threw = false;
		try {
			(ctx.actual as () => unknown)();
		} catch (err) {
			threw = true;
			thrown = err;
		}
		if (!threw) {
			ctx.fail(
				"toThrowErrorMatchingSnapshot",
				undefined,
				"<throws>",
				"expected function to throw",
			);
		}
		const message = thrown instanceof Error ? thrown.message : String(thrown);
		assertSnapshot(ctx, "toThrowErrorMatchingSnapshot", message, hint);
	},

	/** @throws {AssertionError} always — see {@link INLINE_UNSUPPORTED}. */
	toMatchInlineSnapshot: (): void => {
		ctx.fail(
			"toMatchInlineSnapshot",
			ctx.actual,
			undefined,
			INLINE_UNSUPPORTED,
		);
	},

	/** @throws {AssertionError} always — see {@link INLINE_UNSUPPORTED}. */
	toThrowErrorMatchingInlineSnapshot: (): void => {
		ctx.fail(
			"toThrowErrorMatchingInlineSnapshot",
			ctx.actual,
			undefined,
			INLINE_UNSUPPORTED,
		);
	},
});
