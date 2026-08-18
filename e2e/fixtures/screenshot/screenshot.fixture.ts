"use browser";

import { expect, test } from "bun:test";
import { page, screenshot } from "use-browser/context";

test("screenshot() with no arguments captures the current page", async () => {
	document.body.innerHTML = `<h1 id="t">auto name</h1>`;
	const path = await screenshot();
	expect(path).toContain("screenshot_fixture");
	expect(path.endsWith(".png")).toBe(true);
	console.log(`auto path: ${path}`);
});

test("screenshot() names the file when given a string", async () => {
	document.body.innerHTML = `<h1>named</h1>`;
	const path = await screenshot("named-shot");
	console.log(`named path: ${path}`);
});

test("screenshot() writes a jpeg when asked", async () => {
	document.body.innerHTML = `<h1>jpeg</h1>`;
	const path = await screenshot({
		name: "jpeg-shot",
		format: "jpeg",
		quality: 60,
	});
	expect(path.endsWith(".jpg")).toBe(true);
	console.log(`jpeg path: ${path}`);
});

test("two calls in one test write two files", async () => {
	document.body.innerHTML = `<h1>first</h1>`;
	const first = await screenshot();
	document.body.innerHTML = `<h1>second</h1>`;
	const second = await screenshot();
	expect(first).not.toBe(second);
	console.log(`repeat paths: ${first} ${second}`);
});

test("page.screenshot() is the same capture", async () => {
	document.body.innerHTML = `<h1>via page</h1>`;
	const path = await page.screenshot("page-shot");
	console.log(`page path: ${path}`);
});
