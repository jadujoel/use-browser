import type { SerializedError } from "../types";
import { errorPayload } from "./error-payload";
import { AssertionError } from "./expect";
import { safeStringify } from "./safe-stringify";

export const serializeError = (err: unknown): SerializedError => {
	const base = errorPayload(err);
	if (!(err instanceof Error)) return base;

	const extras: {
		cause?: SerializedError;
		matcherName?: string;
		actualPreview?: string;
		expectedPreview?: string;
	} = {};

	if (err.cause !== undefined) {
		extras.cause = serializeError(err.cause);
	}

	if (err instanceof AssertionError) {
		extras.matcherName = err.matcherName;
		extras.actualPreview = safeStringify(err.actual);
		extras.expectedPreview = safeStringify(err.expected);
	}

	return { ...base, ...extras };
};
