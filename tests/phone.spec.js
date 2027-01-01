const { test, expect, open, prompt, longScript } = require("./helpers");

test("fits on a phone, and a tap pauses", async ({ page }) => {
	await open(page, [{ name: "Long", data: longScript }]);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
	await page.click("#toggleSettings");
	await expect(page.locator("#lineSpacing")).toBeVisible();
	await page.click("#closeSettings");
	await prompt(page);
	await page.touchscreen.tap(200, 300);
	await expect(page.locator("#playPause")).toHaveAttribute("aria-label", "Resume");
	const box = await page.locator("#prompterControls").boundingBox();
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
});

// In every state of the page: nothing sticks out, and everything can be tapped.
async function expectToFit(page) {
	const problems = await page.evaluate(() => {
		const found = [];
		const root = document.documentElement;
		if (root.scrollWidth > innerWidth || root.scrollHeight > innerHeight)
			found.push(`the page is ${root.scrollWidth}x${root.scrollHeight}`);
		const isPrompting = !!document.querySelector("#framecontainer.open");
		for (const el of document.querySelectorAll(isPrompting ? "#prompterControls :is(button, [role=slider])" : "button, select, input")) {
			if (el.closest("#prompt, #toolbar") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: false }))
				continue;
			const { width, height, left, right } = (el.closest("label") || el).getBoundingClientRect();
			if (width && (width < 40 || height < 40 || left < 0 || right > innerWidth))
				found.push(`${el.id || el.textContent || el.name}: ${width}x${height} at ${left}`);
		}
		return found;
	});
	expect(problems).toEqual([]);
}

test("everything fits and is large enough to tap", async ({ page }) => {
	await open(page, [{ name: "Long", data: longScript }]);
	const settings = page.locator("#settings");
	if (await settings.isVisible())
		await page.click("#closeSettings");
	await expectToFit(page);
	await page.click("#toggleSettings");
	await expect(settings).toBeVisible();
	await expectToFit(page);
	// The script stays in view, to see what the settings change.
	const seen = await page.evaluate(() => {
		const script = document.getElementById("promptcontainer").getBoundingClientRect();
		const panel = document.getElementById("settings").getBoundingClientRect();
		return Math.max((panel.top - script.top) / innerHeight, (panel.left - script.left) / innerWidth);
	});
	expect(seen).toBeGreaterThan(0.2);
	await page.click("#closeSettings");
	await page.click("#toggleScripts");
	await expect(page.locator("#scriptPanel")).toHaveCSS("transform", "none");
	await expectToFit(page);
	await page.click("#closeScripts");
	await expect(page.locator("#scriptPanel")).toBeHidden();
	await page.click("#showHistory");
	await expect(page.locator("#historyDialog")).toBeVisible();
	await expectToFit(page);
	await page.click("#historyDialog [data-close]");
	await prompt(page);
	await expectToFit(page);
	// With both switches, and without the speed.
	await page.evaluate(() => {
		document.getElementById("spokenLanguage").hidden = false;
		for (const id of ["slower", "faster", "prompterTime"])
			document.getElementById(id).hidden = true;
	});
	await expectToFit(page);
});

test("makes room for a keyboard that covers the page", async ({ page }) => {
	await open(page, [{ name: "Long", data: longScript }]);
	await page.evaluate(() => {
		Object.defineProperty(visualViewport, "height", { configurable: true, get: () => innerHeight * 0.5 });
		visualViewport.dispatchEvent(new Event("resize"));
	});
	const { bottom, half } = await page.evaluate(() => ({
		bottom: document.getElementById("promptcontainer").getBoundingClientRect().bottom, half: innerHeight / 2 }));
	expect(bottom).toBeLessThanOrEqual(half + 1);
	await page.evaluate(() => {
		delete visualViewport.height;
		visualViewport.dispatchEvent(new Event("resize"));
	});
	expect(await page.evaluate(() => document.body.style.height)).toBe("");
});

test("the voice download fits and can be dismissed", async ({page}) => {
	await open(page);
	if (!await page.locator("#settings").isVisible()) await page.click("#toggleSettings");
	await page.click("#followVoice");
	const dialog = page.locator("#voiceDialog");
	await expect(dialog).toBeVisible();
	expect(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
	await page.tap("#voiceCancel");
	await expect(page.locator("#followVoice")).not.toBeChecked();
});
