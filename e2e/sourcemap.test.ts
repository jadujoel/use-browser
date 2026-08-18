import { describe, expect, test } from "bun:test";
import type { Backend } from "../src/driver";

const TEST_TIMEOUT_MS = 60_000;

const fixturePath = (name: string): string =>
	new URL(`./fixtures/sourcemap/${name}`, import.meta.url).pathname;

interface SpawnResult {
	readonly combined: string;
	readonly exitCode: number;
}

const runFixture = async (
	name: string,
	backend?: Backend,
): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: ["bun", "test", fixturePath(name)],
		stdout: "pipe",
		stderr: "pipe",
		env:
			backend === undefined
				? process.env
				: { ...process.env, BTR_BACKEND: backend },
	});
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	const exitCode = await proc.exited;
	return { combined: stdout + stderr, exitCode };
};

/**
 * Regression guard. A browser stack names positions inside the bundle, which the
 * page carries as one inline module script. Reports used to point at the end of
 * the test file and printed a code frame around the wrong lines.
 */
describe("source maps — failures point at the user's line", () => {
	test(
		"reports the failing assertion's own line and column",
		async () => {
			const result = await runFixture("assertion-line.fixture.ts");
			expect(result.exitCode).not.toBe(0);
			// The assertion sits on line 9 of the fixture.
			expect(result.combined).toContain("assertion-line.fixture.ts:9:");
			// The code frame is drawn from that line of the real file.
			expect(result.combined).toContain(
				'9 | \texpect(heading.textContent).toBe("BTR_EXPECTED_TEXT");',
			);
			// No frame may leak the page's own URL, whichever form it takes.
			expect(result.combined).not.toContain("data:text/html");
			expect(result.combined).not.toContain("127.0.0.1");
		},
		TEST_TIMEOUT_MS,
	);

	// WebKit and Chrome print frames in different formats, and the default
	// backend only exercises one of them per platform.
	test(
		"maps chrome-backend stacks too",
		async () => {
			const result = await runFixture("assertion-line.fixture.ts", "chrome");
			expect(result.exitCode).not.toBe(0);
			expect(result.combined).toContain("assertion-line.fixture.ts:9:");
			expect(result.combined).not.toContain("data:text/html");
			expect(result.combined).not.toContain("127.0.0.1");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"a failure inside a helper module names the helper in the message",
		async () => {
			const result = await runFixture("helper-failure.fixture.ts");
			expect(result.exitCode).not.toBe(0);
			// The helper holds the assertion on line 5.
			expect(result.combined).toContain("expect-helper.ts:5:");
			// The code frame still points at the call site in the test file.
			expect(result.combined).toContain("helper-failure.fixture.ts:7:");
		},
		TEST_TIMEOUT_MS,
	);
});
