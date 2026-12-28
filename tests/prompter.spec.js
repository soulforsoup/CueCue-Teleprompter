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

test("the first press of space starts it, before it does by itself", async ({ page }) => {
	await page.click("#promptIt");
	const frame = page.frameLocator("#teleprompterframe");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
	await page.keyboard.press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Pause", { timeout: 1000 });
	await expectMoving(frame);
	await page.keyboard.press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
	// Past the moment when it would start by itself.
	const stopped = await position(frame);
	await page.waitForTimeout(3000);
	expect(await position(frame)).toBe(stopped);
});

test("keys pressed while it loads aren't lost", async ({ page }) => {
	await page.route("**/js/teleprompter.js", async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 1500));
		await route.continue();
	});
	await page.click("#promptIt");
	await page.waitForTimeout(300);
	await page.keyboard.press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Pause", { timeout: 2700 });
	await expectMoving(page.frameLocator("#teleprompterframe"));
	// And the prompter has the focus.
	await page.keyboard.press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
});

test("resizing doesn't pause it, or undo a pause", async ({ page }) => {
	const frame = await prompt(page);
	await expectMoving(frame);
	const moving = () => frame.locator(".prompt").evaluate((el) => el.getAnimations().length);
	const resize = (width) => page.locator("#teleprompterframe").evaluate((el, width) => { el.style.width = width; }, width);
	await resize("80%");
	for (let i = 0; i < 8; i++) {
		expect(await moving()).toBe(1);
		await page.waitForTimeout(100);
	}
	await page.keyboard.press("Space");
	await expect.poll(moving).toBe(0);
	await resize("100%");
	await page.waitForTimeout(900);
	expect(await moving()).toBe(0);
});

test("space acts immediately, and once while it's held", async ({ page }) => {
	const frame = await prompt(page);
	const animations = await frame.locator(".prompt").evaluate((el) => {
		const press = (repeat) => {
			document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", repeat }));
			return el.getAnimations().length;
		};
		return [press(false), press(true), press(false), press(true)];
	});
	expect(animations).toEqual([0, 0, 1, 1]);
});

test("two screens pause at the same place, and resume", async ({ page, context }) => {
	await page.selectOption("#secondary", "2");
	const opened = context.waitForEvent("page");
	const frame = await prompt(page);
	const second = await opened;
	const other = () => second.locator(".prompt").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m42);
	await page.bringToFront();
	await expectMoving(frame);
	await expect.poll(other).toBeLessThan(-1);
	await frame.locator("body").press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
	await page.waitForTimeout(500);
	const stopped = await other();
	await page.waitForTimeout(500);
	expect(await other()).toBe(stopped);
	await page.mouse.move(400, 300);
	await page.click("#playPause");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Pause");
	await expectMoving(frame);
	await expect.poll(async () => Math.abs(await other() - stopped)).toBeGreaterThan(2);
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

// Records where the paragraph being read is in every frame, while it does something.
async function record(page, frame, action) {
	await frame.locator(".prompt").evaluate((el) => {
		const distance = (p) => {
			const { top, bottom } = p.getBoundingClientRect();
			return Math.max(top - innerHeight / 2, innerHeight / 2 - bottom, 0);
		};
		const paragraph = [...el.querySelectorAll("p")].sort((a, b) => distance(a) - distance(b))[0];
		window.positions = [];
		window.recording = true;
		(function next() {
			const rect = paragraph.getBoundingClientRect();
			positions.push({ top: rect.top, height: rect.height });
			if (recording)
				requestAnimationFrame(next);
		})();
	});
	await action();
	return frame.locator(".prompt").evaluate(() => {
		window.recording = false;
		return window.positions;
	});
}

async function pressSlowly(page, key) {
	for (let i = 0; i < 5; i++) {
		await page.keyboard.press(key);
		await page.waitForTimeout(150);
	}
}

for (const [name, primary] of [["", "1"], [" when upside down", "4"]]) {
	test("changing the text size keeps the place" + name, async ({ page }) => {
		await page.selectOption("#primary", primary);
		const frame = await prompt(page);
		await page.locator("#prompterProgress").press("PageUp");
		for (let i = 0; i < 3; i++)
			await page.locator("#prompterProgress").press("PageUp");
		await page.mouse.click(400, 300);
		await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
		for (const key of ["ArrowRight", "ArrowLeft"]) {
			const positions = await record(page, frame, () => pressSlowly(page, key));
			expect(positions[0].height).not.toBe(positions.at(-1).height);
			// What's being read stays in the middle of the screen, give or take a line.
			for (const { top, height } of positions) {
				expect(top).toBeLessThan(400 + 90);
				expect(top + height).toBeGreaterThan(400 - 90);
			}
		}
	});
}

test("changing the speed doesn't jump", async ({ page }) => {
	const frame = await prompt(page);
	const positions = await record(page, frame, () => pressSlowly(page, "ArrowDown"));
	for (let i = 1; i < positions.length; i++)
		expect(positions[i].top).toBeLessThanOrEqual(positions[i - 1].top + 0.1);
	expect(positions[0].top - positions.at(-1).top).toBeGreaterThan(10);
});

test("the progress bar can be clicked and dragged", async ({ page }) => {
	const frame = await prompt(page);
	await page.mouse.move(400, 300); // Shows the controls.
	await expect(page.locator("#prompterControls")).toHaveCSS("opacity", "1");
	const bar = await page.locator("#prompterProgress").boundingBox();
	const y = bar.y + bar.height / 2;
	const progress = () => frame.locator(".prompt").evaluate((el) =>
		-el.getBoundingClientRect().top / (el.clientHeight - innerHeight));
	await page.mouse.click(bar.x + bar.width / 2, y);
	await expect.poll(progress).toBeCloseTo(0.5, 1);
	await expectMoving(frame);
	await page.mouse.move(bar.x + bar.width / 2, y);
	await page.mouse.down();
	await page.mouse.move(bar.x + bar.width * 0.2, y + 60, { steps: 5 });
	await expect.poll(progress).toBeCloseTo(0.2, 1);
	await page.mouse.up();
	await expectMoving(frame);
	// It stops at the end, and continues from anywhere else.
	await page.mouse.click(bar.x + bar.width - 1, y);
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume", { timeout: 10000 });
	await page.mouse.click(bar.x + bar.width * 0.3, y);
	await expect(playPause(page)).toHaveAttribute("aria-label", "Pause");
	await expectMoving(frame);
	// The keys still go to the prompter.
	await page.keyboard.press("Space");
	await expect(playPause(page)).toHaveAttribute("aria-label", "Resume");
});

test("leaving fullscreen goes back to the editor", async ({ page }) => {
	await prompt(page);
	test.skip(!await page.evaluate(() => !!document.fullscreenElement), "No fullscreen here.");
	await page.evaluate(() => document.exitFullscreen());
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
	const progress = () => page.locator("#prompterProgress").evaluate((el) => parseFloat(el.style.getPropertyValue("--progress")));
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

// Where it starts depends on the focus area and on what the editor shows.
for (const [name, primary] of [["", "1"], [" when upside down", "4"]]) {
	test("starts with the first line in the middle" + name, async ({ page }) => {
		await page.selectOption("#primary", primary);
		await page.click("#promptIt");
		const line = page.frameLocator("#teleprompterframe").locator(".prompt p").first();
		await expect(line).toBeVisible();
		await page.waitForTimeout(900);
		const { top, bottom } = await line.evaluate((el) => el.getBoundingClientRect().toJSON());
		expect(Math.abs((primary === "4" ? bottom : top) - await page.evaluate(() => innerHeight / 2))).toBeLessThan(2);
	});

	test("starts from the line at the top of the editor" + name, async ({ page }) => {
		await page.selectOption("#primary", primary);
		// The second line of a paragraph.
		await page.evaluate(() => {
			const box = document.getElementById("promptcontainer");
			const range = document.createRange();
			const text = box.querySelectorAll("p")[5].firstChild;
			range.setStart(text, text.data.indexOf("line 5"));
			range.setEnd(text, text.length);
			box.scrollTop += range.getClientRects()[0].top - box.getBoundingClientRect().top;
		});
		await page.click("#promptIt");
		const line = page.frameLocator("#teleprompterframe").locator(".prompt p").nth(5);
		await expect(line).toBeVisible();
		await page.waitForTimeout(900);
		const middle = await line.evaluate((el) => {
			const range = document.createRange();
			range.setStart(el.firstChild, el.firstChild.data.indexOf("line 5"));
			range.setEnd(el.firstChild, el.firstChild.length);
			const rect = range.getClientRects()[0];
			return (rect.top + rect.bottom) / 2 - innerHeight / 2;
		});
		expect(Math.abs(middle)).toBeLessThan(90);
		// The button still goes to the first line.
		await page.mouse.move(400, 300);
		await page.click("#restart");
		await expect.poll(() => page.locator("#prompterProgress").evaluate((el) => parseFloat(el.style.getPropertyValue("--progress")))).toBeLessThan(3);
	});
}

test("starts at the bottom when that's where it's read", async ({ page }) => {
	await page.selectOption("#focus", "2");
	await page.click("#promptIt");
	const frame = page.frameLocator("#teleprompterframe");
	await expect(frame.locator(".prompt p").first()).toBeVisible();
	await page.waitForTimeout(900);
	const line = await frame.locator(".prompt p").first().boundingBox();
	const area = await frame.locator("#overlayFocus").boundingBox();
	expect(Math.abs(line.y - area.y)).toBeLessThan(15);
});
