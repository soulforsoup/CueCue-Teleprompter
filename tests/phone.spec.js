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
