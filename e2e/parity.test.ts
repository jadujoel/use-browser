import { describe, expect, test } from "bun:test";
import { runUserFile } from "../src/bundle-runner";
import type { TestResult } from "../src/types";

const TEST_TIMEOUT_MS = 120_000;

const fixturePath = (name: string): string =>
	new URL(`./fixtures/parity/${name}`, import.meta.url).pathname;

const describeFailures = (results: readonly TestResult[]): string =>
	results
		.filter((r) => !r.ok)
		.map((r) => `${r.name}: ${r.error?.message ?? "<no error>"}`)
		.join("\n");

const runFixture = async (name: string): Promise<readonly TestResult[]> => {
	const { results } = await runUserFile({ userFile: fixturePath(name) });
	return results;
};

const expectAllPass = (results: readonly TestResult[]): void => {
	expect(describeFailures(results)).toBe("");
	expect(results.length).toBeGreaterThan(0);
};

describe("bun:test parity — matchers", () => {
	test(
		"value matchers behave like bun:test",
		async () => {
			expectAllPass(await runFixture("value.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"structural matchers and asymmetric matchers behave like bun:test",
		async () => {
			expectAllPass(await runFixture("structural.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"async chains, assertion counting, and custom matchers work",
		async () => {
			expectAllPass(await runFixture("async.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"mocks, spies, and fake timers work",
		async () => {
			expectAllPass(await runFixture("mocks.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"unsupported members fail with a message that names the limitation",
		async () => {
			expectAllPass(await runFixture("unsupported.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"browser-only assertions pass in the page",
		async () => {
			expectAllPass(await runFixture("browser-only.fixture.ts"));
		},
		TEST_TIMEOUT_MS,
	);
});

const runOnHost = async (
	path: string,
): Promise<{ readonly exitCode: number; readonly output: string }> => {
	const proc = Bun.spawn({
		cmd: ["bun", "test", path],
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr] = await Promise.all([
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	return { exitCode: await proc.exited, output: stdout + stderr };
};

describe('bun:test parity — "use browser" files reported by the host', () => {
	test(
		"a browser-side skip stays a skip, and a todo stays a todo",
		async () => {
			const result = await runOnHost(fixturePath("host-statuses.fixture.ts"));
			if (result.exitCode !== 0) {
				throw new Error(`expected exit 0\n${result.output}`);
			}
			expect(result.output).toContain("1 pass");
			expect(result.output).toContain("1 skip");
			expect(result.output).toContain("1 todo");
			expect(result.output).toContain("0 fail");
		},
		TEST_TIMEOUT_MS,
	);

	test(
		"a snapshot taken in the page is written next to the test file",
		async () => {
			const fixture = fixturePath("host-snapshot.fixture.ts");
			const snapPath = `${new URL("./fixtures/parity/__snapshots__/", import.meta.url).pathname}host-snapshot.fixture.ts.snap`;
			// A fresh handle per call: a BunFile created before a delete keeps
			// reporting the state it saw.
			const snapshotExists = (): Promise<boolean> =>
				Bun.file(snapPath).exists();
			const snapshotText = (): Promise<string> => Bun.file(snapPath).text();
			if (await snapshotExists()) await Bun.file(snapPath).delete();

			const first = await runOnHost(fixture);
			if (first.exitCode !== 0) {
				throw new Error(`expected exit 0\n${first.output}`);
			}
			expect(await snapshotExists()).toBe(true);
			const written = await snapshotText();
			expect(written).toContain('"browser": true');

			// The second run compares against the file instead of writing it.
			const second = await runOnHost(fixture);
			if (second.exitCode !== 0) {
				throw new Error(`expected exit 0\n${second.output}`);
			}
			expect(await snapshotText()).toBe(written);

			// A tampered snapshot must fail the run.
			await Bun.write(
				snapPath,
				written.replace('"browser": true', '"browser": false'),
			);
			const third = await runOnHost(fixture);
			expect(third.exitCode).not.toBe(0);
			expect(third.output).toContain("does not match");

			await Bun.file(snapPath).delete();
		},
		TEST_TIMEOUT_MS,
	);
});

/**
 * The strongest guard in the suite: the same fixture runs under the real
 * `bun test` and under the browser shim. A matcher that behaves differently
 * fails on exactly one side, and the counts stop matching.
 */
describe("bun:test parity — same fixture, both runtimes", () => {
	const PORTABLE_FIXTURES = [
		"value.fixture.ts",
		"structural.fixture.ts",
		"async.fixture.ts",
		"mocks.fixture.ts",
	] as const;

	for (const fixture of PORTABLE_FIXTURES) {
		test(
			`${fixture} passes identically on the host and in the browser`,
			async () => {
				const host = await runOnHost(fixturePath(fixture));
				const browser = await runFixture(fixture);

				if (host.exitCode !== 0) {
					throw new Error(
						`real bun:test failed for ${fixture}\n${host.output}`,
					);
				}
				expect(describeFailures(browser)).toBe("");
				expect(host.output).toContain(`${browser.length} pass`);
			},
			TEST_TIMEOUT_MS,
		);
	}
});

describe("bun:test parity — declaration modifiers", () => {
	test(
		"skip, todo, failing, each, retry, and onTestFinished are honoured",
		async () => {
			const results = await runFixture("modifiers.fixture.ts");
			const byName = new Map(results.map((r) => [r.name, r]));

			expect(byName.get("plain test runs")?.status).toBe("pass");
			expect(byName.get("skipped test")?.status).toBe("skip");
			expect(byName.get("todo test")?.status).toBe("todo");
			expect(byName.get("xtest is skipped")?.status).toBe("skip");
			expect(byName.get("failing test is expected to throw")?.status).toBe(
				"pass",
			);
			expect(byName.get("if(true) runs")?.status).toBe("pass");
			expect(byName.get("if(false) is skipped")?.status).toBe("skip");
			expect(byName.get("skipIf(true) is skipped")?.status).toBe("skip");
			expect(byName.get("todoIf(true) is a todo")?.status).toBe("todo");

			// `.each` fills the label and binds the row to the arguments.
			expect(byName.get("adds 1 + 2 = 3")?.status).toBe("pass");
			expect(byName.get("adds 2 + 3 = 5")?.status).toBe("pass");
			expect(byName.get("named row ada")?.status).toBe("pass");

			expect(byName.get("options object carries a timeout")?.status).toBe(
				"pass",
			);
			expect(byName.get("retry re-runs a flaky body")?.status).toBe("pass");
			expect(byName.get("previous teardown ran")?.status).toBe("pass");

			expect(byName.get("skipped suite > inside skipped suite")?.status).toBe(
				"skip",
			);
			expect(byName.get("suite for a > row is bound")?.status).toBe("pass");
			expect(byName.get("suite for b > row is bound")?.status).toBe("pass");

			const unexpected = results.filter((r) => !r.ok);
			expect(describeFailures(unexpected)).toBe("");
		},
		TEST_TIMEOUT_MS,
	);
});

describe("bun:test parity — snapshots", () => {
	test(
		"a first run records snapshots and a second run compares them",
		async () => {
			const first = await runUserFile({
				userFile: fixturePath("snapshots.fixture.ts"),
			});
			expect(describeFailures(first.results)).toBe("");

			const keys = Object.keys(first.recordedSnapshots).sort();
			expect(keys).toEqual([
				"error message snapshot 1",
				"object snapshot 1",
				"string snapshot with a hint: greeting 1",
			]);
			expect(first.recordedSnapshots["error message snapshot 1"]).toBe(
				'"kaboom"',
			);

			// Same values: the comparison passes.
			const second = await runUserFile({
				userFile: fixturePath("snapshots.fixture.ts"),
				snapshots: { saved: first.recordedSnapshots, update: false },
			});
			expect(describeFailures(second.results)).toBe("");

			// A changed saved value must fail the matcher.
			const tampered = {
				...first.recordedSnapshots,
				"object snapshot 1": '{\n  "a": 9,\n  "b": 9,\n}',
			};
			const third = await runUserFile({
				userFile: fixturePath("snapshots.fixture.ts"),
				snapshots: { saved: tampered, update: false },
			});
			const failed = third.results.find((r) => r.name === "object snapshot");
			expect(failed?.ok).toBe(false);
			expect(failed?.error?.matcherName).toBe("toMatchSnapshot");
			expect(failed?.error?.message).toContain("does not match");

			// Update mode overwrites instead of failing.
			const fourth = await runUserFile({
				userFile: fixturePath("snapshots.fixture.ts"),
				snapshots: { saved: tampered, update: true },
			});
			expect(describeFailures(fourth.results)).toBe("");
			expect(fourth.recordedSnapshots["object snapshot 1"]).toBe(
				first.recordedSnapshots["object snapshot 1"],
			);
		},
		TEST_TIMEOUT_MS,
	);
});
