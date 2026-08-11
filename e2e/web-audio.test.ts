import { describe, expect, test } from "bun:test";
import type { Backend } from "../src/driver";

const TEST_TIMEOUT_MS = 60_000;

const examplePath = new URL("../example/web-audio.test.ts", import.meta.url)
	.pathname;

interface SpawnResult {
	readonly combined: string;
	readonly exitCode: number;
}

const runExampleOn = async (backend: Backend): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: ["bun", "test", examplePath],
		stdout: "pipe",
		stderr: "pipe",
		env: { ...process.env, BTR_BACKEND: backend },
	});
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	const exitCode = await proc.exited;
	return { combined: stdout + stderr, exitCode };
};

/**
 * Regression guard. The Web Audio example used to drive a live `AudioContext`
 * and wait for `onended`. That works on WebKit, but headless Chrome — the
 * default backend on Linux CI — keeps a live context `suspended` until a user
 * gesture, so the test only ever failed on CI. Running the example against the
 * Chrome backend explicitly makes the failure reproducible on macOS too.
 */
describe("web audio — example runs on every backend", () => {
	test(
		"chrome backend: offline rendering completes and onended fires",
		async () => {
			const result = await runExampleOn("chrome");
			if (result.exitCode !== 0) {
				throw new Error(
					`expected exit 0, got ${result.exitCode}\n${result.combined}`,
				);
			}
			expect(result.combined).toContain("2 pass");
			expect(result.combined).toContain("0 fail");
		},
		TEST_TIMEOUT_MS,
	);

	test.skipIf(process.platform !== "darwin")(
		"webkit backend: offline rendering completes and onended fires",
		async () => {
			const result = await runExampleOn("webkit");
			if (result.exitCode !== 0) {
				throw new Error(
					`expected exit 0, got ${result.exitCode}\n${result.combined}`,
				);
			}
			expect(result.combined).toContain("2 pass");
			expect(result.combined).toContain("0 fail");
		},
		TEST_TIMEOUT_MS,
	);
});
