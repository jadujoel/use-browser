import { describe, expect, test } from "bun:test";

const TEST_TIMEOUT_MS = 60_000;

const fixturePath = (name: string): string =>
	new URL(`./fixtures/uncaught/${name}`, import.meta.url).pathname;

interface SpawnResult {
	readonly combined: string;
	readonly exitCode: number;
}

const runFixture = async (name: string): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: ["bun", "test", fixturePath(name)],
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	const exitCode = await proc.exited;
	return { combined: stdout + stderr, exitCode };
};

/**
 * Regression guard. Errors that escape the test's call stack — a throw from a
 * `setTimeout` callback, a floating promise rejection — used to be swallowed
 * by the browser. A done-style test then hung until the harness timeout, which
 * reported "timeout after 5000ms" and hid the assertion that actually failed.
 */
describe("uncaught errors fail the running test", () => {
	test(
		"assertion thrown from a timer is reported, not a timeout",
		async () => {
			const result = await runFixture("timer-throw.fixture.ts");
			expect(result.exitCode).not.toBe(0);
			expect(result.combined).toContain("AssertionError: expected 1 to be 2");
			expect(result.combined).not.toContain("timeout after");
			// The next test must still run — the capture is per-test.
			expect(result.combined).toContain("1 pass");
			expect(result.combined).toContain("1 fail");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"floating promise rejection fails the test that created it",
		async () => {
			const result = await runFixture("unhandled-rejection.fixture.ts");
			expect(result.exitCode).not.toBe(0);
			expect(result.combined).toContain("BTR_FLOATING_REJECTION");
			expect(result.combined).not.toContain("timeout after");
		},
		TEST_TIMEOUT_MS,
	);
});
