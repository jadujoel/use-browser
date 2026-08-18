import type { SerializedError } from "../types";

/**
 * Name / message / stack of a thrown value, in the shape the host expects.
 *
 * This is the whole payload for a `"use browser"` script failure. Test
 * failures carry more (matcher name, value previews) — `serializeError` in
 * `./serialize-error.ts` builds on this and adds them.
 */
export const errorPayload = (err: unknown): SerializedError => {
	if (!(err instanceof Error)) {
		return { name: "Error", message: String(err) };
	}
	if (err.stack === undefined) {
		return { name: err.name, message: err.message };
	}
	return { name: err.name, message: err.message, stack: err.stack };
};
