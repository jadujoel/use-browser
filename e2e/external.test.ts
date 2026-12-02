import { describe, expect, test } from "bun:test";

/**
 * External-target mode: the script runs inside a real page instead of the
 * loopback control page.
 *
 * The target is a local server the test starts, so the case needs no network
 * and stays deterministic: the served document is the only source of the text
 * the script reads, which is exactly what makes it a real test of the mode.
 */

const TEST_TIMEOUT_MS = 60_000;

const REPO_ROOT = new URL("..", import.meta.url).pathname;

const PAGE = `<!doctype html>
<html>
	<head><meta charset="utf-8"><title>external target</title></head>
	<body>
		<h1>served by the target server</h1>
		<p>first paragraph</p>
		<p>second paragraph</p>
	</body>
</html>`;

interface SpawnResult {
	readonly stdout: string;
	readonly stderr: string;
	readonly combined: string;
	readonly exitCode: number;
}

const runFixture = async (
	fixture: string,
	env: Record<string, string>,
): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: ["bun", fixture],
		cwd: REPO_ROOT,
		env: { ...process.env, ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	const exitCode = await proc.exited;
	return { stdout, stderr, combined: stdout + stderr, exitCode };
};

/** Starts a server that answers every request with the target page. */
const startTarget = async (): Promise<{
	readonly url: string;
	readonly stop: () => void;
}> => {
	const server = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: () =>
			new Response(PAGE, {
				headers: { "content-type": "text/html; charset=utf-8" },
			}),
	});
	return {
		url: `http://127.0.0.1:${server.port}/`,
		stop: () => server.stop(true),
	};
};

describe("external target — a script runs inside a real page", () => {
	test(
		"reads the target page, not the loopback control page",
		async () => {
			const target = await startTarget();
			try {
				const result = await runFixture("e2e/fixtures/external/target.ts", {
					BTR_TARGET_URL: target.url,
				});
				expect(result.exitCode).toBe(0);
				// The document the script saw is the one the target served.
				expect(result.combined).toContain("title: external target");
				expect(result.combined).toContain(
					"heading: served by the target server",
				);
				expect(result.combined).toContain("paragraphs: 2");
				// And the origin is the target's, not the control page's.
				expect(result.combined).toContain(
					`origin: ${new URL(target.url).origin}`,
				);
				expect(result.combined).not.toContain("__btrControlUrl");
			} finally {
				target.stop();
			}
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"a failing script exits non-zero and maps the stack to its own file",
		async () => {
			const target = await startTarget();
			try {
				const result = await runFixture("e2e/fixtures/external/failing.ts", {
					BTR_TARGET_URL: target.url,
				});
				expect(result.exitCode).toBe(1);
				expect(result.combined).toContain("boom from the target script");
				// The stack names the fixture's own file and line, not the bundle.
				expect(result.combined).toContain("external/failing.ts");
				expect(result.combined).not.toContain("at <anonymous>");
			} finally {
				target.stop();
			}
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"a script without a target keeps the loopback behaviour",
		async () => {
			const result = await runFixture("e2e/fixtures/external/target.ts", {
				BTR_TARGET_URL: "",
			});
			// Without a target the script runs in the control page, which has
			// no heading and no origin of its own.
			expect(result.combined).toContain("heading:");
			expect(result.combined).not.toContain("served by the target server");
		},
		TEST_TIMEOUT_MS,
	);
});
