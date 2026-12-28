// Earlier versions of the scripts.
const { test, expect, open, ready, createScript, content, storedScripts } = require("./helpers");

const versions = (page) => page.locator("#historyList button");
const preview = (page) => page.frameLocator("#historyPreview").locator("body");

async function replaceText(page, text) {
	await page.click("#prompt p");
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type(text);
}

async function saveByHand(page) {
	await page.click("#saveScript");
	await expect(page.locator("#scriptStatusText")).toContainText("Saved in this browser");
}

async function openHistory(page) {
	await page.click("#showHistory");
	await expect(page.locator("#historyDialog")).toBeVisible();
}

test("shows and restores earlier versions, and restoring can be undone", async ({ page }) => {
	await open(page);
	await expect(page.locator("#showHistory")).toBeDisabled();
	await createScript(page, "Speech", "The first version");
	await saveByHand(page);
	await expect(page.locator("#scriptWords")).toContainText("3 words");
	await replaceText(page, "The second version, which is longer");
	await saveByHand(page);
	await openHistory(page);
	await expect(versions(page)).toHaveText([/Current version · 6 words/, /Saved by you · 3 words/]);
	await expect(page.locator("#historyRestore")).toBeDisabled();
	await versions(page).nth(1).click();
	await expect(preview(page)).toHaveText("The first version");
	await page.click("#historyRestore");
	await expect(page.locator("#historyDialog")).toBeHidden();
	expect(await content(page)).toBe("<p>The first version</p>");
	expect((await storedScripts(page))[0].data).toBe("<p>The first version</p>");
	await openHistory(page);
	await expect(versions(page)).toHaveCount(3);
	await versions(page).nth(1).click();
	await expect(preview(page)).toHaveText("The second version, which is longer");
});

test("keeps what was deleted, but not every keystroke", async ({ page }) => {
	await open(page);
	await createScript(page, "Speech", "Many words that took a long time to write");
	await expect(page.locator("#scriptStatusText")).toContainText("Saved in this browser");
	await page.keyboard.type(" and some more");
	await expect(page.locator("#scriptStatusText")).toContainText("Unsaved");
	await expect(page.locator("#scriptStatusText")).toContainText("Saved in this browser");
	await replaceText(page, "Oops");
	await openHistory(page);
	await expect(versions(page)).toHaveCount(2);
	await versions(page).nth(1).click();
	await expect(preview(page)).toHaveText("Many words that took a long time to write and some more");
	await page.click("#historyCopy");
	await expect(page.locator("#scriptTitle")).toHaveText(/^Speech \(/);
	expect(await content(page)).toContain("Many words");
	expect((await storedScripts(page)).map((script) => script.data)[0]).toBe("<p>Oops</p>");
});

test("starts a new version after a few minutes, and stays after reloading", async ({ page }) => {
	await page.clock.install();
	await open(page);
	await createScript(page, "Speech", "One");
	await page.clock.runFor(1000);
	await page.keyboard.type(" two");
	await page.clock.runFor(1000);
	await page.clock.runFor(6 * 60 * 1000);
	await page.keyboard.type(" three");
	await page.clock.runFor(1000);
	page.on("dialog", (dialog) => dialog.accept());
	await page.reload();
	await ready(page);
	await openHistory(page);
	await expect(versions(page)).toHaveText([/3 words/, /2 words/]);
});

test("scripts from before keep their original, without running its code", async ({ page }) => {
	const old = '<p>Original</p><img src="missing" onerror="parent.hacked = 1"><script>parent.hacked = 2</script>';
	await open(page, [{ name: "Old", data: old }]);
	await replaceText(page, "Changed");
	await openHistory(page);
	await expect(versions(page)).toHaveCount(2);
	await versions(page).nth(1).click();
	await expect(preview(page)).toContainText("Original");
	expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("deleting a script deletes its history", async ({ page }) => {
	await open(page);
	await createScript(page, "Secret", "Private words");
	await saveByHand(page);
	const count = () => page.evaluate(() => versionStore.list(scriptStore.getLast()).then((list) => list.length));
	expect(await count()).toBe(1);
	const id = await page.evaluate(() => scriptStore.getLast());
	await page.click("#toggleScripts");
	await page.click("[aria-label='Delete Secret']");
	await page.click("#deleteDialogConfirm");
	expect(await page.evaluate((id) => versionStore.list(id), id)).toEqual([]);
});

test("the oldest versions go first when there are too many", async ({ page }) => {
	await open(page);
	const left = await page.evaluate(async () => {
		for (let i = 0; i < 110; i++)
			await versionStore.record("x", { data: "text " + i, modified: i * 1e6 }, null, i === 3 ? "saved" : null);
		return (await versionStore.list("x")).map((version) => version.data);
	});
	expect(left).toHaveLength(100);
	expect(left[0]).toBe("text 109");
	expect(left[99]).toBe("text 3");
	expect(left[98]).toBe("text 11");
});

test("writing works without a history", async ({ page }) => {
	await page.addInitScript(() => {
		IDBFactory.prototype.open = () => { throw new Error("Not allowed"); };
	});
	await open(page);
	await createScript(page, "Speech", "Hello");
	await expect(page.locator("#scriptStatusText")).toContainText("Saved in this browser");
	const asked = page.waitForEvent("dialog");
	page.click("#showHistory");
	const dialog = await asked;
	expect(dialog.message()).toContain("still saved as usual");
	await dialog.dismiss();
});
