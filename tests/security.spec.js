// Scripts come from anywhere: opening one must never run code.
const { test, expect, open, createScript, content, prompt } = require("./helpers");

const run = "parent.hacked=window.hacked=1";
const attacks = [
	`<script>${run}</script>`,
	`<img src=x onerror="${run}">`,
	`<svg onload="${run}"><script>${run}</script><animate onbegin="${run}" attributeName=x dur=1s></svg>`,
	`<svg><a xlink:href="javascript:${run}"><text>click me</text></a></svg>`,
	`<a href="javascript:${run}">click me</a>`,
	`<a href="java&#10;script:${run}">click me</a>`,
	`<a href="data:text/html,<script>${run}</script>">click me</a>`,
	`<iframe src="javascript:${run}"></iframe>`,
	`<iframe srcdoc="<script>${run}</script>"></iframe>`,
	`<object data="javascript:${run}"></object><embed src="javascript:${run}">`,
	`<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=${run}&gt;">`,
	`<math href="javascript:${run}" onclick="${run}"><mi onmouseover="${run}">x</mi></math>`,
	`<details open ontoggle="${run}">x</details><video><source onerror="${run}"></video>`,
	`<form action="javascript:${run}"><button>click me</button></form>`,
	`<base href="https://example.invalid/"><meta http-equiv="refresh" content="0;url=https://example.invalid/">`,
	`<div style="position:fixed;inset:0" onpointermove="${run}">x</div>`,
	`<span data-cke-realelement="${encodeURIComponent(`<img src=x onerror="${run}">`)}">x</span>`
];

test("malicious files don't run code, in the editor or the prompter", async ({ page }) => {
	await page.route("https://example.invalid/**", (route) => route.abort());
	await open(page);
	await page.setInputFiles("#importInput", {
		name: "attack.html",
		mimeType: "text/html",
		buffer: Buffer.from("<p>Start</p>" + attacks.map((attack) => `<div>${attack}</div>`).join("") + "<p>End</p>")
	});
	await expect(page.locator("#scriptTitle")).toHaveText("attack");
	await page.waitForTimeout(500);
	const html = await content(page);
	expect(html).toContain("Start");
	expect(html).not.toMatch(/<script|\son\w+\s*=|javascript:|srcdoc|<base|<meta|<object|<embed/i);
	const frame = await prompt(page);
	await page.waitForTimeout(500);
	expect(await frame.locator("body").evaluate(() => window.hacked)).toBeUndefined();
	expect(await page.evaluate(() => window.hacked)).toBeUndefined();
	expect(page.url()).toMatch(/^http:\/\/localhost/);
});

for (const file of ["./", "teleprompter.html", "credits.html"]) {
	test(`the policy of ${file} blocks code that isn't the site's`, async ({ page }) => {
		await page.goto(file);
		const blocked = await page.evaluate(async () => {
			const violations = [];
			document.addEventListener("securitypolicyviolation", (event) => violations.push(event.effectiveDirective));
			const holder = document.createElement("div");
			holder.innerHTML = '<img src="missing.png" onerror="window.hacked = 1">';
			document.body.append(holder);
			for (const source of ["window.hacked = 2", null]) {
				const script = document.createElement("script");
				if (source)
					script.textContent = source;
				else
					script.src = "https://example.invalid/evil.js";
				document.body.append(script);
			}
			await new Promise((resolve) => setTimeout(resolve, 700));
			return { hacked: window.hacked, violations };
		});
		expect(blocked.hacked).toBeUndefined();
		expect(blocked.violations.length).toBeGreaterThanOrEqual(3);
	});
}

test("nothing is blocked in normal use", async ({ page }) => {
	const blocked = [];
	page.on("console", (message) => {
		if (/content.security.policy|refused to/i.test(message.text()))
			blocked.push(message.text());
	});
	await open(page);
	await createScript(page, "Speech", "Hello");
	await page.setInputFiles("#importInput", require("path").join(__dirname, "fixtures/speech.docx"));
	await expect(page.locator("#scriptTitle")).toHaveText("speech");
	await page.click("#toolbar [aria-label='Equation']");
	await page.fill(".tox-dialog textarea", "x^2");
	await page.click(".tox-dialog button:has-text('Insert')");
	await page.click(".segmented label:has-text('Dark')");
	await prompt(page);
	expect(blocked).toEqual([]);
});

test("other sites can't control the prompter", async ({ context, baseURL }) => {
	// A page that may have errors: WebKit reports the messages that it blocks as such.
	const page = await context.newPage();
	// The same server under another name is another site for browsers.
	await page.goto(baseURL.replace("localhost", "127.0.0.1") + "blank.html");
	const embed = (url) => page.evaluate((src) => new Promise((resolve) => {
		window.messages = window.messages || [];
		window.onmessage = (event) => messages.push(event.data);
		const frame = document.querySelector("iframe") || document.body.appendChild(document.createElement("iframe"));
		frame.onload = () => resolve();
		frame.src = src;
	}), url);
	const embedded = () => page.frames()[1];
	await embed(baseURL + "blank.html");
	// Something to prompt, or it wouldn't start.
	await embedded().evaluate(() => {
		localStorage.setItem("IFTeleprompterSettings", JSON.stringify({ data: { fontSize: 100, speed: 10,
			acceleration: 1.2, promptWidth: 84, focusMode: 3, prompterStyle: "2", primary: 1, secondary: 0, timer: false } }));
		localStorage.setItem("IFTeleprompterSession", JSON.stringify({ html: "Private" }));
	});
	await embed(baseURL + "teleprompter.html");
	await expect(embedded().locator(".prompt")).toHaveText("Private");
	await page.evaluate(() => document.querySelector("iframe").contentWindow.postMessage({ request: 14 }, "*")); // Close.
	await page.waitForTimeout(1500);
	await expect(embedded().locator(".prompt")).toHaveText("Private");
	expect(await page.evaluate(() => messages)).toEqual([]);
});

test("other sites can't embed the editor", async ({ page, baseURL }) => {
	await page.goto(baseURL.replace("localhost", "127.0.0.1") + "blank.html");
	await page.evaluate((src) => new Promise((resolve) => {
		const frame = document.body.appendChild(document.createElement("iframe"));
		frame.onload = () => resolve();
		frame.src = src;
	}), baseURL);
	await expect(page.frameLocator("iframe").locator("#promptIt")).toBeHidden();
	await expect(page.frameLocator("iframe").locator("html")).toHaveCSS("display", "none");
});
