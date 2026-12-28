const base = require("@playwright/test");
const { expect } = base;

// Fails the test if the page throws an error.
const test = base.test.extend({
	page: async ({ page }, use) => {
		const errors = [];
		page.on("pageerror", (error) => errors.push(error.message));
		await use(page);
		expect(errors, "errors in the page").toEqual([]);
	}
});

// Opens the site, with these scripts already stored: [{ name, data }, ...]
async function open(page, scripts = []) {
	if (scripts.length) {
		const stored = scripts.map((script, index) => ({ id: "script" + index, editable: true, ...script }));
		await page.addInitScript((value) => {
			if (location.protocol !== "about:" && !localStorage.getItem("IFTeleprompterSideBar"))
				localStorage.setItem("IFTeleprompterSideBar", value);
		}, JSON.stringify(stored));
	}
	await page.goto("./");
	await ready(page);
}

async function ready(page) {
	await page.waitForFunction(() => window.scriptManager && scriptManager.isReady());
}

async function createScript(page, name, text) {
	await page.click("#newScript");
	await page.fill("#scriptName", name);
	await page.keyboard.press("Enter");
	await expect(page.locator("#scriptTitle")).toHaveText(name);
	await expect(page.locator("#prompt")).toBeFocused();
	if (text)
		await page.keyboard.type(text);
}

const content = (page) => page.evaluate(() => scriptManager.getContent());

const storedScripts = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("IFTeleprompterSideBar") || "[]"));

async function setSlider(page, id, value) {
	await page.locator("#" + id).fill(String(value));
}

// Starts prompting in the same window, and returns the prompter's frame once it moves.
async function prompt(page) {
	await page.click("#promptIt");
	await expect(page.locator("#framecontainer")).toBeVisible();
	const frame = page.frameLocator("#teleprompterframe");
	await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/, { timeout: 15000 });
	return frame;
}

const position = (frame) => frame.locator(".prompt").evaluate((el) => el.getBoundingClientRect().top);

// Lines that can be told apart, enough to scroll through.
const longScript = Array.from({ length: 12 }, (_, i) => `<p>Good evening everyone, this is line ${i} of the script.</p>`).join("");

module.exports = { test, expect, open, ready, createScript, content, storedScripts, setSlider, prompt, position, longScript };
