import { describe, expect, test } from "bun:test";

/**
 * Run mode: `bun <file>` on a script that carries the `"use browser"`
 * directive. Every case spawns a real `bun` process from the repo root, so the
 * top-level `preload` in `bunfig.toml` is what installs the plugin — the same
 * path a user gets.
 */

const TEST_TIMEOUT_MS = 60_000;

const REPO_ROOT = new URL("..", import.meta.url).pathname;

const fixture = (name: string): string => `e2e/fixtures/run/${name}`;

interface SpawnOptions {
	readonly args?: readonly string[];
	readonly env?: Readonly<Record<string, string>>;
}

interface SpawnResult {
	readonly stdout: string;
	readonly stderr: string;
	readonly combined: string;
	readonly exitCode: number;
}

const runScript = async (
	name: string,
	options: SpawnOptions = {},
): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: ["bun", fixture(name), ...(options.args ?? [])],
		cwd: REPO_ROOT,
		env: { ...process.env, ...(options.env ?? {}) },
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

const expectExit = (result: SpawnResult, code: number): void => {
	if (result.exitCode === code) return;
	throw new Error(
		`expected exit ${code}, got ${result.exitCode}\n${result.combined}`,
	);
};

describe("run mode — bun <file>", () => {
	test(
		"runs a directive script in the browser and forwards its console output",
		async () => {
			const result = await runScript("hello.ts");
			expectExit(result, 0);
			expect(result.combined).toContain("hello from the browser");
			expect(result.combined).toContain("sampleRate: 48000");
			expect(result.combined).toContain("title: hello-script");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"waits for a top-level await before ending the run",
		async () => {
			const result = await runScript("top-level-await.ts");
			expectExit(result, 0);
			expect(result.combined).toContain("before await");
			expect(result.combined).toContain("after await");
			expect(result.combined.indexOf("before await")).toBeLessThan(
				result.combined.indexOf("after await"),
			);
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"bundles what the script imports into the page",
		async () => {
			const result = await runScript("with-import.ts");
			expectExit(result, 0);
			expect(result.combined).toContain("rendered: hello browser");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"leaves a script without the directive on the host",
		async () => {
			const result = await runScript("no-directive.ts");
			expectExit(result, 0);
			expect(result.combined).toContain("host globals present: true");
			expect(result.combined).toContain("no window here: true");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"--useBrowser puts a script without the directive in the browser",
		async () => {
			const forced = await runScript("forced.ts", { args: ["--useBrowser"] });
			expectExit(forced, 0);
			expect(forced.combined).toContain("window is here: true");

			const plain = await runScript("forced.ts");
			expectExit(plain, 0);
			expect(plain.combined).toContain("window is here: false");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"BTR_FORWARD_CONSOLE=0 drops browser output",
		async () => {
			const result = await runScript("hello.ts", {
				env: { BTR_FORWARD_CONSOLE: "0" },
			});
			expectExit(result, 0);
			expect(result.combined).not.toContain("hello from the browser");
		},
		TEST_TIMEOUT_MS,
	);
});

describe("run mode — ending a long-lived script", () => {
	test(
		"keepAlive holds the run open until exit",
		async () => {
			const result = await runScript("keep-alive.ts");
			expectExit(result, 0);
			expect(result.combined).toContain("module evaluated");
			// The state itself is backend-specific: headless Chrome applies the
			// autoplay policy, so a live AudioContext starts suspended there.
			expect(result.combined).toContain("timer fired, state:");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"exit(code) becomes the exit code of the host process",
		async () => {
			const result = await runScript("exit-code.ts");
			expectExit(result, 3);
			expect(result.combined).toContain("asking for exit code 3");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"BTR_RUN_TIMEOUT_MS ends a script that never exits",
		async () => {
			const result = await runScript("never-exits.ts", {
				env: { BTR_RUN_TIMEOUT_MS: "800" },
			});
			expectExit(result, 1);
			expect(result.combined).toContain("holding the run open");
			expect(result.combined).toContain("did not finish within 800ms");
			expect(result.combined).toContain("BTR_RUN_TIMEOUT_MS");
		},
		TEST_TIMEOUT_MS,
	);
});

describe("run mode — failures", () => {
	test(
		"a throw during module evaluation exits 1 with a source-mapped stack",
		async () => {
			const result = await runScript("throws.ts");
			expectExit(result, 1);
			expect(result.combined).toContain("before the throw");
			expect(result.combined).toContain("Error: script blew up");
			// The stack names the user's own file and the line that threw, not the
			// URL the page was navigated to.
			expect(result.combined).toContain("e2e/fixtures/run/throws.ts:4:");
			expect(result.combined).not.toContain("data:text/html");
			expect(result.combined).not.toContain("127.0.0.1");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"a failure writes a screenshot and names it in the output",
		async () => {
			const result = await runScript("throws.ts");
			expectExit(result, 1);
			const match = /screenshot: (\S+\.png)/.exec(result.combined);
			if (match?.[1] === undefined) {
				throw new Error(`no screenshot path in output\n${result.combined}`);
			}
			const path = match[1].startsWith("/")
				? match[1]
				: `${REPO_ROOT}${match[1].replace(/^\.\//, "")}`;
			expect(await Bun.file(path).exists()).toBe(true);
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"an error escaping into the event loop ends a long-lived script",
		async () => {
			const result = await runScript("late-error.ts");
			expectExit(result, 1);
			expect(result.combined).toContain("module evaluated");
			expect(result.combined).toContain("late failure inside a timer");
			expect(result.combined).toContain("e2e/fixtures/run/late-error.ts:10:");
		},
		TEST_TIMEOUT_MS,
	);
});

describe("run mode — script API inside a test", () => {
	test(
		"keepAlive and exit name the run mode they belong to",
		async () => {
			const proc = Bun.spawn({
				cmd: ["bun", "test", `./${fixture("script-api-in-test.fixture.ts")}`],
				cwd: REPO_ROOT,
				stdout: "pipe",
				stderr: "pipe",
			});
			const [stdout, stderr] = await Promise.all([
				new Response(proc.stdout).text(),
				new Response(proc.stderr).text(),
			]);
			const exitCode = await proc.exited;
			const combined = stdout + stderr;
			if (exitCode !== 0) {
				throw new Error(`expected exit 0, got ${exitCode}\n${combined}`);
			}
			expect(combined).toContain("2 pass");
			expect(combined).toContain("0 fail");
		},
		TEST_TIMEOUT_MS,
	);
});
