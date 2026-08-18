/**
 * Name of the test the harness is currently running. Snapshot keys and
 * assertion-count errors both need it, and neither should import the harness
 * itself — that would make the module graph cyclic.
 */
let currentTestName: string | undefined;

export const setCurrentTestName = (name: string | undefined): void => {
	currentTestName = name;
};

export const getCurrentTestName = (): string =>
	currentTestName ?? "<outside a test>";

/** The raw name, or undefined outside a test — screenshot names need that. */
export const peekCurrentTestName = (): string | undefined => currentTestName;
