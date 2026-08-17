export interface SerializedError {
	readonly name: string;
	readonly message: string;
	readonly stack?: string;
	readonly cause?: SerializedError;
	readonly matcherName?: string;
	readonly actualPreview?: string;
	readonly expectedPreview?: string;
}

/**
 * How a browser-side test finished. `ok` stays for the "did it fail" question;
 * `status` carries the distinction between a pass, a skip, and a todo.
 */
export type TestStatus = "pass" | "fail" | "skip" | "todo";

export interface TestResult {
	readonly name: string;
	readonly ok: boolean;
	readonly status: TestStatus;
	readonly durationMs: number;
	readonly error?: SerializedError;
}

export const SENTINEL_PREFIX = "__BTR__:" as const;

export interface TestResultWithMeta extends TestResult {
	readonly screenshotPath?: string;
}
