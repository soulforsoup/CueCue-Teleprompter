const { test, expect, open } = require("./helpers");
const { mandarin, install } = require("./voice-helpers");

const wav = require("path").join(__dirname, "fixtures", "mandarin.wav");
test.skip(({ browserName }) => browserName !== "chromium", "Chromium file microphone");
test.use({
    launchOptions: {
        args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--use-file-for-fake-audio-capture=" + wav + "%noloop"
        ]
    }
});

test("follows Mandarin character by character, in one continuous scroll", async ({ page }) => {
    test.setTimeout(90000);
    await open(page, [{ name: "Speech", data: mandarin }]);
    await page.selectOption("#voiceLanguage", "zh");
    await install(page, "53.");
    await page.click("#promptIt");
    const frame = page.frameLocator("#teleprompterframe");
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 15000 });
    await frame.locator(".prompt").evaluate((prompt) => {
        window.path = [];
        (function record() {
            path.push([performance.now(), -prompt.getBoundingClientRect().top]);
            requestAnimationFrame(record);
        })();
    });
    const worker = page.workers()[0];
    // The last character of the fourth sentence.
    await expect
        .poll(() => worker.evaluate(() => tracker.script[tracker.cursor].i), { timeout: 40000 })
        .toBeGreaterThanOrEqual(81);
    const path = await frame.locator(".prompt").evaluate(() => window.path);
    expect(Math.min(...path.slice(1).map(([, y], i) => y - path[i][1]))).toBeGreaterThan(-0.6);
    // Between the first and last movement, count the tenths of a second without any.
    const end = path.at(-1)[1],
        from = path.findIndex(([, y]) => y > path[0][1] + 40),
        to = path.findIndex(([, y]) => y > end - 40);
    let still = 0, all = 0, last = path[from];
    for (const point of path.slice(from, to)) {
        if (point[0] - last[0] < 100) continue;
        all++;
        still += point[1] - last[1] < 0.3;
        last = point;
    }
    console.log("still " + still + " of " + all);
    expect(all).toBeGreaterThan(50);
    expect(still / all).toBeLessThan(0.2);
});
