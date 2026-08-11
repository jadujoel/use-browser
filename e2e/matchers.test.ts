import { describe, expect, test } from "bun:test";
import { runUserFile } from "../src/bundle-runner";

const TEST_TIMEOUT_MS = 30_000;

const fixturePath = (name: string): string =>
	new URL(`./fixtures/phase2/${name}`, import.meta.url).pathname;

/**
 * Regression guard. The browser `expect` shim used to omit `toBeCloseTo` and
 * to ignore the custom label that `bun:test` accepts as a second argument, so
 * `expect(value, "label").toBeCloseTo(...)` failed with
 * "toBeCloseTo is not a function" instead of running the assertion.
 */
describe("expect shim — toBeCloseTo and custom labels", () => {
	test(
		"matchers.fixture: toBeCloseTo behaves like bun:test and labels prefix messages",
		async () => {
			const { results } = await runUserFile({
				userFile: fixturePath("matchers.fixture.ts"),
			});

			const byName = new Map(results.map((r) => [r.name, r]));
			expect(results).toHaveLength(7);

			expect(byName.get("toBeCloseTo default precision")?.ok).toBe(true);
			expect(byName.get("toBeCloseTo explicit digits")?.ok).toBe(true);
			expect(byName.get("toBeCloseTo negation")?.ok).toBe(true);
			expect(byName.get("toBeCloseTo infinity")?.ok).toBe(true);

			const failure = byName.get("toBeCloseTo failure carries matcher name");
			expect(failure?.ok).toBe(false);
			expect(failure?.error?.name).toBe("AssertionError");
			expect(failure?.error?.matcherName).toBe("toBeCloseTo");
			expect(failure?.error?.message).toContain("to be close to 50");

			const labelled = byName.get("custom label prefixes the failure message");
			expect(labelled?.ok).toBe(false);
			expect(labelled?.error?.message).toBe("detune start: expected 1 to be 2");

			const negated = byName.get("custom label survives negation");
			expect(negated?.ok).toBe(false);
			expect(negated?.error?.message).toBe(
				"detune end: expected 1 not to be 1",
			);
		},
		TEST_TIMEOUT_MS,
	);
});
