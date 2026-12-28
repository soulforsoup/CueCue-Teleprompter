const { defineConfig, devices } = require("@playwright/test");

const PORT = 8124;

module.exports = defineConfig({
	testDir: "tests",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [["list"], ["github"]] : "list",
	use: {
		baseURL: `http://localhost:${PORT}/`,
		viewport: { width: 1280, height: 800 },
		trace: "retain-on-failure"
	},
	webServer: {
		command: `python3 -m http.server ${PORT}`,
		port: PORT,
		stderr: "ignore",
		reuseExistingServer: !process.env.CI
	},
	projects: [
		{ name: "chromium", use: { browserName: "chromium" } },
		{ name: "firefox", use: { browserName: "firefox" } },
		// The engine of Safari.
		{ name: "webkit", use: { browserName: "webkit" } },
		{ name: "phone", use: { ...devices["iPhone 15"] }, testMatch: "phone.spec.js" },
		{ name: "phone-landscape", use: { ...devices["iPhone 15 landscape"] }, testMatch: "phone.spec.js" },
		{ name: "tablet", use: { ...devices["iPad (gen 11)"] }, testMatch: "phone.spec.js" }
	].map((project) => project.testMatch ? project : { ...project, testIgnore: "phone.spec.js" })
});
