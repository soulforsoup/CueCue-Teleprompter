// GitHub Pages lets browsers reuse files for 10 minutes. After an update, that can't mix versions.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { test, expect, ready } = require("./helpers");

const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

test("an update replaces every file at once", async ({ page }) => {
	let version = 1;
	const server = http.createServer((request, response) => {
		const name = new URL(request.url, "http://localhost").pathname.replace(/\/$/, "/index.html");
		const file = path.join(root, name);
		if (!file.startsWith(root) || !fs.existsSync(file))
			return response.writeHead(404).end();
		response.writeHead(200, {
			"Content-Type": types[path.extname(file)] || "application/octet-stream",
			"Cache-Control": "max-age=600"
		});
		response.end(Buffer.concat([
			fs.readFileSync(file),
			Buffer.from(name === "/js/appearance.js" ? `\nwindow.version = ${version};` : "")
		]));
	});
	await new Promise((resolve) => server.listen(0, resolve));
	try {
		await page.goto(`http://localhost:${server.address().port}/`);
		await ready(page);
		await page.evaluate(() => navigator.serviceWorker.ready);
		await page.waitForFunction(() => navigator.serviceWorker.controller);
		version = 2;
		await page.goto(page.url());
		await ready(page);
		expect(await page.evaluate(() => window.version)).toBe(2);
	} finally {
		server.closeAllConnections();
		server.close();
	}
});
