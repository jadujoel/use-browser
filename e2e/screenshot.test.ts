import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";

/**
 * `screenshot()` inside a `"use browser"` file. Every case spawns a real `bun`
 * process from the repo root, because the point of the feature is the host
 * control channel the runner sets up — not anything the page can do alone.
 */

const TEST_TIMEOUT_MS = 60_000;

const REPO_ROOT = new URL("..", import.meta.url).pathname;

/** Own directory, so the assertions cannot trip over other runs' files. */
const OUT_DIR = "test-results/screenshot-e2e";

interface SpawnResult {
	readonly stdout: string;
	readonly stderr: string;
	readonly combined: string;
	readonly exitCode: number;
}

const spawn = async (cmd: readonly string[]): Promise<SpawnResult> => {
	const proc = Bun.spawn({
		cmd: [...cmd],
		cwd: REPO_ROOT,
		env: { ...process.env, BTR_SCREENSHOTS_DIR: OUT_DIR },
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

const pathAfter = (label: string, output: string): string => {
	const match = new RegExp(`${label}: (\\S+)`).exec(output);
	if (match?.[1] === undefined) {
		throw new Error(`no "${label}" line in output\n${output}`);
	}
	return match[1];
};

const readImage = async (path: string): Promise<Uint8Array> => {
	const file = Bun.file(`${REPO_ROOT}${path}`);
	if (!(await file.exists())) throw new Error(`missing image: ${path}`);
	return new Uint8Array(await file.arrayBuffer());
};

const isPng = (bytes: Uint8Array): boolean =>
	bytes[0] === 0x89 &&
	bytes[1] === 0x50 &&
	bytes[2] === 0x4e &&
	bytes[3] === 0x47;

const isJpeg = (bytes: Uint8Array): boolean =>
	bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

const cleanup = async (): Promise<void> => {
	await rm(`${REPO_ROOT}${OUT_DIR}`, { recursive: true, force: true });
};

describe("screenshot() from inside a browser test", () => {
	let result: SpawnResult;

	beforeAll(async () => {
		await cleanup();
		result = await spawn([
			"bun",
			"test",
			"./e2e/fixtures/screenshot/screenshot.fixture.ts",
		]);
	}, TEST_TIMEOUT_MS);

	afterAll(cleanup);

	test("the fixture passes", () => {
		if (result.exitCode !== 0) {
			throw new Error(
				`expected exit 0, got ${result.exitCode}\n${result.combined}`,
			);
		}
		expect(result.combined).toContain("5 pass");
		expect(result.combined).toContain("0 fail");
	});

	test("a no-argument call writes a PNG named after the file and the test", async () => {
		const path = pathAfter("auto path", result.combined);
		expect(path).toBe(
			`${OUT_DIR}/screenshot_fixture-screenshot_with_no_arguments_captures_the_current_page-1.png`,
		);
		expect(isPng(await readImage(path))).toBe(true);
	});

	test("an explicit name is used as given", async () => {
		const path = pathAfter("named path", result.combined);
		expect(path).toBe(`${OUT_DIR}/named_shot.png`);
		expect(isPng(await readImage(path))).toBe(true);
	});

	test("a jpeg request writes real JPEG bytes", async () => {
		const path = pathAfter("jpeg path", result.combined);
		expect(path).toBe(`${OUT_DIR}/jpeg_shot.jpg`);
		expect(isJpeg(await readImage(path))).toBe(true);
	});

	test("two calls in one test write two different files", async () => {
		const line = pathAfter("repeat paths", result.combined);
		const second = /repeat paths: \S+ (\S+)/.exec(result.combined)?.[1];
		if (second === undefined) throw new Error("no second repeat path");
		expect(line).not.toBe(second);
		expect(line.endsWith("-1.png")).toBe(true);
		expect(second.endsWith("-2.png")).toBe(true);
		// Different DOM, so the two images cannot be byte-identical.
		const [a, b] = await Promise.all([readImage(line), readImage(second)]);
		expect(a.byteLength > 0 && b.byteLength > 0).toBe(true);
		expect(Bun.deepEquals(a, b)).toBe(false);
	});

	test("page.screenshot() writes the same way", async () => {
		const path = pathAfter("page path", result.combined);
		expect(path).toBe(`${OUT_DIR}/page_shot.png`);
		expect(isPng(await readImage(path))).toBe(true);
	});
});

describe("screenshot() from inside a browser script", () => {
	afterAll(cleanup);

	test(
		"a `bun <file>` script captures the page too",
		async () => {
			await cleanup();
			const result = await spawn(["bun", "./e2e/fixtures/run/screenshot.ts"]);
			if (result.exitCode !== 0) {
				throw new Error(
					`expected exit 0, got ${result.exitCode}\n${result.combined}`,
				);
			}
			const path = pathAfter("script path", result.combined);
			expect(path).toBe(`${OUT_DIR}/script_shot.png`);
			expect(isPng(await readImage(path))).toBe(true);
		},
		TEST_TIMEOUT_MS,
	);
});
