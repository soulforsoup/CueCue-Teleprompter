const path = require("path");
const { test, expect, open, ready, createScript } = require("./helpers");

test("works without internet after the first visit", async ({ page, context, browserName }) => {
	test.skip(browserName !== "chromium", "Playwright can only take service workers offline in Chromium.");
	await open(page);
	await page.evaluate(() => navigator.serviceWorker.ready);
	await context.setOffline(true);
	await page.reload();
	await ready(page);
	await createScript(page, "Offline", "Text");
	await page.setInputFiles("#importInput", path.join(__dirname, "fixtures/speech.docx"));
	await expect(page.locator("#scriptTitle")).toHaveText("speech");
	await page.click("#promptIt");
	await expect(page.frameLocator("#teleprompterframe").locator(".prompt")).toContainText("Good evening");
});

test("every file kept for offline use exists", async ({ request }) => {
	const worker = await (await request.get("sw.js")).text();
	const files = [...worker.matchAll(/^\t\t"([^"]+)"/gm)].map((match) => match[1]);
	expect(files.length).toBeGreaterThan(20);
	for (const file of files)
		expect((await request.get(file)).status(), file).toBe(200);
});
