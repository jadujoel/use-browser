import { describe, expect, test } from "bun:test";
import { launchVisibleChrome } from "../src/headful-chrome";

/**
 * The CDP view: the script runs in a Chrome with a window on screen.
 *
 * The case starts a real browser, which puts a window in front of whoever
 * runs the suite, so it is opt-in: set `BTR_TEST_HEADFUL=1` to run it. It
 * needs a Chrome on the machine; without one it skips.
 */

const TEST_TIMEOUT_MS = 90_000;

const REPO_ROOT = new URL("..", import.meta.url).pathname;

const PAGE = `<!doctype html>
<html>
	<head><meta charset="utf-8"><title>headful target</title></head>
	<body>
		<h1>served by the target server</h1>
		<p>first paragraph</p>
		<p>second paragraph</p>
	</body>
</html>`;

interface SpawnResult {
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
	return { combined: stdout + stderr, exitCode };
};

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

describe("CDP view — the script runs in a visible browser", () => {
	test(
		"runs the script in a Chrome the user can see",
		async () => {
			if (process.env.BTR_TEST_HEADFUL !== "1") {
				console.log("skipped — set BTR_TEST_HEADFUL=1 to run the browser case");
				return;
			}
			let chrome: Awaited<ReturnType<typeof launchVisibleChrome>> | undefined;
			try {
				chrome = await launchVisibleChrome();
			} catch (err) {
				console.log(
					`skipped — no browser to start (${
						err instanceof Error ? err.message : String(err)
					})`,
				);
				return;
			}
			const target = await startTarget();
			try {
				const result = await runFixture("e2e/fixtures/external/target.ts", {
					BTR_CDP_URL: chrome.endpoint,
					BTR_TARGET_URL: target.url,
				});
				expect(result.exitCode).toBe(0);
				expect(result.combined).toContain("title: headful target");
				expect(result.combined).toContain(
					"heading: served by the target server",
				);
				expect(result.combined).toContain("paragraphs: 2");
			} finally {
				target.stop();
				chrome.stop();
			}
		},
		TEST_TIMEOUT_MS,
	);
});
