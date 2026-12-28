// Creating, saving, importing and downloading scripts.
const path = require("path");
const fs = require("fs");
const { test, expect, open, ready, createScript, content, storedScripts } = require("./helpers");

const status = (page) => page.locator("#scriptStatusText");
const openList = async (page) => {
	await page.click("#toggleScripts");
	await expect(page.locator("#scriptPanel")).toHaveClass("open");
};

test("starts with a draft that can be edited", async ({ page }) => {
	await open(page);
	await expect(page).toHaveTitle("CueCue");
	await expect(page.locator("#scriptTitle")).toHaveText("My script");
	await expect(status(page)).toContainText("Ready to edit");
	expect(await content(page)).toContain("Delete this text");
	// Nothing to keep, or to be reminded of, until it's changed.
	page.on("dialog", (dialog) => { throw new Error("It asked: " + dialog.message()); });
	await page.reload();
	await ready(page);
	expect(await storedScripts(page)).toHaveLength(0);
	await page.click("#prompt p");
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.type("My own words");
	await expect(status(page)).toHaveText(/^Saved in this browser only/);
	expect(await content(page)).toBe("<p>My own words</p>");
	expect((await storedScripts(page)).map((script) => [script.name, script.data])).toEqual([["My script", "<p>My own words</p>"]]);
	// Deleting the last script starts over.
	await openList(page);
	await page.click("[aria-label='Delete My script']");
	await page.click("#deleteDialogConfirm");
	expect(await content(page)).toContain("Delete this text");
	expect(await storedScripts(page)).toHaveLength(0);
});

test("the draft can be renamed and saved without changing it", async ({ page }) => {
	await open(page);
	await openList(page);
	await page.click("[aria-label='Rename My script']");
	await page.fill("#scriptName", "Wedding");
	await page.keyboard.press("Enter");
	await expect(page.locator("#scriptTitle")).toHaveText("Wedding");
	expect((await storedScripts(page)).map((script) => script.name)).toEqual(["Wedding"]);
});

test("the guide is read-only", async ({ page }) => {
	await open(page);
	await openList(page);
	await page.click(".script-open >> text=Instructions");
	await expect(page.locator("#scriptTitle")).toHaveText("Instructions");
	await expect(status(page)).toContainText("read only");
	const before = await content(page);
	await page.click("#prompt h3");
	await page.keyboard.type("typing");
	expect(await content(page)).toBe(before);
});

test("saves while typing, and reopens the last script", async ({ page }) => {
	await open(page);
	await createScript(page, "Speech", "Hello there");
	await expect(status(page)).toHaveText(/^Saved in this browser only/);
	expect((await storedScripts(page))[0].data).toContain("Hello there");
	page.on("dialog", (dialog) => dialog.accept());
	await page.reload();
	await ready(page);
	await expect(page.locator("#scriptTitle")).toHaveText("Speech");
	expect(await content(page)).toContain("Hello there");
});

test("keeps scripts apart when switching and undoing", async ({ page }) => {
	await open(page);
	await createScript(page, "First", "Text of the first");
	await createScript(page, "Second", "Text of the second");
	await page.click("#toolbar [aria-label='Undo']");
	expect(await content(page)).not.toContain("first");
	expect((await storedScripts(page))[0].data).toContain("Text of the first");
});

test("says so when the storage is full", async ({ page }) => {
	await open(page, [{ name: "One", data: "<p>One</p>" }]);
	await page.evaluate(() => {
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = function(key, value) {
			if (key === "IFTeleprompterSideBar")
				throw new DOMException("full", "QuotaExceededError");
			return setItem.call(this, key, value);
		};
	});
	await page.click("#prompt p");
	await page.keyboard.type("more");
	await expect(status(page)).toHaveText(/^Not saved/);
});

test("renames and deletes", async ({ page }) => {
	await open(page, [{ name: "One", data: "<p>One</p>" }, { name: "Two", data: "<p>Two</p>" }]);
	await openList(page);
	await page.click("[aria-label='Rename Two']");
	await page.fill("#scriptName", "Three <b>");
	await page.keyboard.press("Enter");
	await expect(page.locator("#scriptTitle")).toHaveText("Three <b>");
	await page.click("[aria-label='Delete Three <b>']");
	await page.click("#deleteDialogConfirm");
	await expect(page.locator("#scriptTitle")).toHaveText("One");
	expect(await storedScripts(page)).toHaveLength(1);
});

test("tracks which scripts were downloaded", async ({ page }) => {
	await open(page, [{ name: "What? A/B", data: "<p>Text</p>" }]);
	await expect(status(page)).toContainText("Not downloaded yet");
	const [download] = await Promise.all([page.waitForEvent("download"), page.click("#downloadScript")]);
	expect(download.suggestedFilename()).toMatch(/^What_[ _]A_B\.html$/);
	expect(fs.readFileSync(await download.path(), "utf8")).toContain("<p>Text</p>");
	await expect(status(page)).toContainText("and downloaded");
});

test("asks before closing with changes that weren't downloaded", async ({ page }) => {
	await open(page);
	await createScript(page, "Speech", "Hello");
	const asked = page.waitForEvent("dialog");
	await page.close({ runBeforeUnload: true });
	const dialog = await asked;
	expect(dialog.type()).toBe("beforeunload");
	await dialog.dismiss();
	await expect(page.locator("#reminderDialog")).toBeVisible();
	await expect(page.locator("#reminderList")).toHaveText("Speech");
});

test("imports Word documents as plain prompter text", async ({ page }) => {
	await open(page);
	await page.setInputFiles("#importInput", path.join(__dirname, "fixtures/speech.docx"));
	await expect(page.locator("#scriptTitle")).toHaveText("speech");
	const html = await content(page);
	expect(html).toContain("<p><strong>Opening — 开场</strong></p>");
	expect(html).toContain("<em>ital</em>");
	expect(html).toMatch(/<ul>\s*<li>point A/);
	expect(html).toContain("cellX");
	expect(html).toMatch(/<p>soft one<\/p>\s*<p>soft two<\/p>/);
	expect(html).not.toMatch(/<img|<h1|marker/);
});

// Drops a file on the text editor, like from a folder.
async function drop(page, name, type, bytes) {
	return page.evaluate(([name, type, bytes]) => {
		const transfer = new DataTransfer();
		transfer.items.add(new File([new Uint8Array(bytes)], name, { type }));
		const send = (event) => document.getElementById("prompt").dispatchEvent(
			new DragEvent(event, { dataTransfer: transfer, bubbles: true, cancelable: true }));
		send("dragover");
		const hinted = document.getElementById("dropHint").checkVisibility();
		send("drop");
		return hinted;
	}, [name, type, [...bytes]]);
}

test("imports files dropped on the page", async ({ page }) => {
	await open(page);
	const file = require("fs").readFileSync(path.join(__dirname, "fixtures/speech.docx"));
	expect(await drop(page, "speech.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", file)).toBe(true);
	await expect(page.locator("#scriptTitle")).toHaveText("speech");
	await expect(page.locator("#dropHint")).toBeHidden();
	expect(await content(page)).toContain("<p><strong>Opening — 开场</strong></p>");
	expect(await storedScripts(page)).toHaveLength(1);
	// Pictures are still for the text editor.
	expect(await drop(page, "a.png", "image/png", Buffer.from("x"))).toBe(false);
	expect(await storedScripts(page)).toHaveLength(1);
});

test("imports text, and refuses other files", async ({ page }) => {
	await open(page);
	const messages = [];
	page.on("dialog", (dialog) => {
		messages.push(dialog.message());
		dialog.accept();
	});
	await page.setInputFiles("#importInput", [
		{ name: "my.notes.txt", mimeType: "text/plain", buffer: Buffer.from("a < b & c\n\nsecond") },
		{ name: "broken.docx", mimeType: "", buffer: Buffer.from("not a document") },
		{ name: "old.doc", mimeType: "application/msword", buffer: Buffer.from("old") }
	]);
	await expect(page.locator("#scriptTitle")).toHaveText("my.notes");
	await expect(page.locator("#prompt p").first()).toHaveText("a < b & c");
	await expect.poll(() => messages.join()).toContain("broken.docx, old.doc");
});

test("cleans up scripts from older versions, without running their code", async ({ page }) => {
	await open(page, [{
		name: "Old",
		data: '<p>Jump <a data-cke-saved-name="7" name="7" id="7" class="cke_anchor">here</a></p>' +
			'<script>window.hacked = 1</script><img src="missing" onerror="window.hacked = 2">'
	}]);
	const html = await content(page);
	expect(html).toContain('id="7"');
	expect(html).not.toMatch(/cke|script|onerror/);
	expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("searching scrolls to the word, below the dialog", async ({ page }) => {
	const lines = Array.from({ length: 60 }, (_, i) => `<p>This is line ${i}${i % 25 === 20 ? " banana" : ""}.</p>`);
	await open(page, [{ name: "Long", data: lines.join("") }]);
	await page.click("#prompt p");
	// Not with the keyboard: WebKit says it's a Mac on every system, which changes the key.
	await page.evaluate(() => tinymce.activeEditor.execCommand("SearchReplace"));
	await page.locator(".tox-dialog input").first().fill("banana");
	const expectVisible = () => expect.poll(() => page.evaluate(() => {
		const match = document.querySelector(".mce-match-marker-selected").getBoundingClientRect();
		const box = document.querySelector("#promptcontainer").getBoundingClientRect();
		const dialog = document.querySelector(".tox-dialog").getBoundingClientRect();
		return match.top >= Math.max(box.top, dialog.bottom) && match.bottom <= box.bottom && scrollY === 0;
	})).toBe(true);
	await page.click(".tox-dialog button:has-text('Find')");
	await expectVisible();
	const first = await page.locator("#promptcontainer").evaluate((el) => el.scrollTop);
	await page.click(".tox-dialog button[aria-label='Next']");
	await expectVisible();
	expect(await page.locator("#promptcontainer").evaluate((el) => el.scrollTop)).toBeGreaterThan(first + 500);
});

test("typing at the bottom keeps the text cursor in view", async ({ page }) => {
	await open(page);
	await createScript(page, "Speech");
	for (let i = 0; i < 20; i++) {
		await page.keyboard.type("Line " + i);
		await page.keyboard.press("Enter");
	}
	await page.keyboard.type("Last");
	const last = await page.locator("#prompt p").last().boundingBox();
	expect(last.y + last.height).toBeLessThanOrEqual(800);
	expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("inserts an equation", async ({ page }) => {
	await open(page);
	await createScript(page, "Maths", "Look: ");
	await page.click("#toolbar [aria-label='Equation']");
	await page.fill(".tox-dialog textarea", "\\frac{a}{b}");
	await page.click(".tox-dialog button:has-text('Insert')");
	await expect(page.locator("#prompt math mfrac")).toHaveCount(1);
	expect(await content(page)).toContain("<mfrac>");
});

test("prompting starts from any line of a long paragraph", async ({ page }) => {
	await open(page, [{ name: "Long", data: "<p>" + Array.from({ length: 300 }, (_, i) => "word" + i).join(" ") + "</p>" }]);
	const box = page.locator("#promptcontainer");
	for (const top of [300, 777, 1500]) {
		// The first word that's more than half in view.
		const expected = await box.evaluate((el, top) => {
			el.scrollTop = top;
			const text = el.querySelector("p").firstChild;
			const range = document.createRange();
			return text.data.split(" ").find((word) => {
				const start = (text.data + " ").indexOf(word + " ");
				range.setStart(text, start);
				range.setEnd(text, start + word.length);
				const rect = range.getBoundingClientRect();
				return (rect.top + rect.bottom) / 2 > el.getBoundingClientRect().top;
			});
		}, top);
		const start = await page.evaluate(() => scriptManager.getStart());
		const text = await box.evaluate((el) => el.querySelector("p").textContent.replace(/\s/g, ""));
		expect(text.slice(start).startsWith(expected)).toBe(true);
	}
});
