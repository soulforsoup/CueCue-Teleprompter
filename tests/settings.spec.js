// Spacing, colours and appearance.
const { test, expect, open, ready, createScript, content, setSlider, prompt } = require("./helpers");

const paragraph = "<p>" + "one two three four five six seven eight nine ten ".repeat(3) + "</p><p>second</p>";

// Distances between lines, relative to the text size.
const measure = (script) => script.evaluate((el) => {
	const size = parseFloat(getComputedStyle(el).fontSize);
	const lines = (node) => {
		const range = document.createRange();
		range.selectNodeContents(node);
		return [...new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))];
	};
	const [first, second] = [...el.querySelectorAll("p")].map(lines);
	return {
		count: first.length,
		line: (first[1] - first[0]) / size,
		break: (second[0] - first[first.length - 1]) / size
	};
});

for (const [line, gap] of [[1.1, 1.1], [2.5, 1.1], [1.1, 3]]) {
	test(`line spacing ${line} and break spacing ${gap} don't affect each other`, async ({ page }) => {
		await open(page, [{ name: "Spacing", data: paragraph }]);
		await setSlider(page, "lineSpacing", line);
		await setSlider(page, "breakSpacing", gap);
		const editor = await measure(page.locator("#prompt"));
		expect(editor.line).toBeCloseTo(line, 1);
		expect(editor.break).toBeCloseTo(gap, 1);
	});
}

test("the prompter looks like the editor", async ({ page }) => {
	await open(page, [{ name: "Spacing", data: paragraph }]);
	await setSlider(page, "lineSpacing", 2);
	await setSlider(page, "breakSpacing", 2.5);
	const editor = await measure(page.locator("#prompt"));
	const prompter = await measure((await prompt(page)).locator(".prompt"));
	expect(prompter.count).toBe(editor.count);
	expect(prompter.line).toBeCloseTo(2, 1);
	expect(prompter.break).toBeCloseTo(2.5, 1);
});

test("every line break is a paragraph", async ({ page }) => {
	await open(page);
	await createScript(page, "Breaks", "a");
	await page.keyboard.press("Enter");
	await page.keyboard.type("b");
	await page.keyboard.press("Shift+Enter");
	await page.keyboard.type("c");
	expect((await content(page)).replace(/\s/g, "")).toBe("<p>a</p><p>b</p><p>c</p>");
});

test("yellow on black without shading by default", async ({ page }) => {
	await open(page, [{ name: "Colours", data: "<p>Text</p>" }]);
	const frame = await prompt(page);
	await expect(frame.locator("body")).toHaveCSS("background-color", "rgb(0, 0, 0)");
	await expect(frame.locator(".prompt")).toHaveCSS("color", "rgb(255, 255, 0)");
	await expect(frame.locator("#overlay")).toBeHidden();
});

test("remembers custom colours and spacing", async ({ page }) => {
	await open(page);
	await setSlider(page, "breakSpacing", 2);
	await page.click("#newStyle");
	await page.fill("#styleName", "Mine");
	await page.fill("#styleBackground", "#003300");
	await page.click("#styleDialog button[type=submit]");
	await expect(page.locator("#promptcontainer")).toHaveCSS("background-color", "rgb(0, 51, 0)");
	await page.reload();
	await ready(page);
	await expect(page.locator("#promptcontainer")).toHaveCSS("background-color", "rgb(0, 51, 0)");
	await expect(page.locator("#breakSpacing")).toHaveValue("2");
});

test("switches to the dark appearance, including the toolbar", async ({ page }) => {
	await open(page);
	await page.click(".segmented label:has-text('Dark')");
	await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
	await expect(page.locator("link[href*='oxide-dark/skin']")).toHaveCount(1);
	await page.reload();
	await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
