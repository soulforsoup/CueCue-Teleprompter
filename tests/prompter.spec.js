// Prompting, in this window and in a second one.
const { test, expect, open, createScript, prompt, position, longScript } = require("./helpers");

const playPause = (page) => page.locator("#playPause");

async function expectMoving(frame) {
	const before = await position(frame);
	await expect.poll(async () => before - await position(frame)).toBeGreaterThan(2);
}

test.beforeEach(async ({ page }) => {
	await open(page, [{ name: "Long", data: longScript }]);
});

test("a click pauses and resumes", async ({ page }) => {
	const frame = await prompt(page);
	await expectMoving(frame);
	await page.mouse.click(400, 400);
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
	await page.waitForTimeout(1000); // It glides to a stop.
	const stopped = await position(frame);
	await page.waitForTimeout(400);
	expect(Math.abs(await position(frame) - stopped)).toBeLessThan(1);
	await page.mouse.click(400, 400);
	await expect(playPause(page)).toHaveAttribute("aria-label", "Pause");
	await expectMoving(frame);
});

test("dragging moves the script", async ({ page }) => {
	const frame = await prompt(page);
	const before = await position(frame);
	await page.mouse.move(400, 600);
	await page.mouse.down();
	await page.mouse.move(400, 400, { steps: 5 });
	await page.mouse.up();
	expect(before - await position(frame)).toBeGreaterThan(150);
});

test("the controls hide, come back, restart and stop", async ({ page }) => {
	const frame = await prompt(page);
	const controls = page.locator("#prompterControls");
	await page.mouse.move(400, 300);
	await expect(controls).toHaveCSS("opacity", "0", { timeout: 8000 });
	await page.mouse.move(420, 320);
	await expect(controls).toHaveCSS("opacity", "1");
	await page.mouse.move(400, 600);
	await page.mouse.down();
	await page.mouse.move(400, 200, { steps: 5 });
	await page.mouse.up();
	expect(await position(frame)).toBeLessThan(-300);
	await page.click("#restart");
	await expect.poll(() => position(frame)).toBeGreaterThan(-100);
	await page.click("#closeIt");
	await expect(page.locator("#framecontainer")).toBeHidden();
});

test("Escape goes back to the editor", async ({ page }) => {
	await prompt(page);
	await page.keyboard.press("Escape");
	await expect(page.locator("#framecontainer")).toBeHidden();
});

test("progress goes up when upside down", async ({ page }) => {
	await page.selectOption("#primary", "4");
	await prompt(page);
	const progress = () => page.locator("#prompterProgress span").evaluate((el) => parseFloat(el.style.width));
	const before = await progress();
	expect(before).toBeLessThan(50);
	await expect.poll(progress).toBeGreaterThan(before);
});

test("a second window can be updated while it runs", async ({ page, context }) => {
	await page.selectOption("#primary", "0");
	await page.selectOption("#secondary", "2");
	const [second] = await Promise.all([context.waitForEvent("page"), page.click("#promptIt")]);
	await expect(second.locator(".prompt")).toContainText("line 0");
	await expect(second.locator(".prompt")).toHaveClass(/flipH/);
	await page.click("#prompt p");
	await page.keyboard.type("LIVE");
	await page.click("#updateIt");
	await expect(second.locator(".prompt")).toContainText("LIVE");
	await page.click("#closeIt");
	await expect.poll(() => second.isClosed()).toBe(true);
});
