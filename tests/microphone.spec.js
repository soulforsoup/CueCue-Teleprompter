const { test, expect, open, ready, position } = require("./helpers");
const { speech, install } = require("./voice-helpers");

const wav = require("path").join(__dirname, "fixtures", "voice.wav");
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
test("real offline TinyASR follows a simulated microphone", async ({ page, context }) => {
    test.setTimeout(75000);
    await open(page, [{ name: "Speech", data: speech }]);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await install(page);
    await context.setOffline(true);
    await page.reload();
    await ready(page);
    await page.evaluate(() => {
        const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (options) => {
            const stream = await get(options);
            window.micTrack = stream.getAudioTracks()[0];
            return stream;
        };
    });
    await page.selectOption("#secondary", "3");
    const popup = page.waitForEvent("popup");
    await page.click("#promptIt");
    const other = await popup;
    const frame = page.frameLocator("#teleprompterframe");
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 15000 });
    const requests = [];
    context.on("request", (r) => requests.push(r.method() + " " + r.url()));
    await expect.poll(() => position(frame), { timeout: 17000 }).toBeLessThan(-100);
    await expect.poll(() => other.locator(".prompt").evaluate(el => el.getBoundingClientRect().bottom-innerHeight)).toBeGreaterThan(50);
    expect(requests).toEqual([]);
    await page.keyboard.press("Space");
    await expect(page.locator("#voiceStatus")).toContainText("paused");
    expect(await page.evaluate(() => micTrack.enabled)).toBe(false);
    const y = await position(frame);
    await page.waitForTimeout(500);
    expect(await position(frame)).toBeCloseTo(y, 0);
    await page.keyboard.press("Space");
    await expect(page.locator("#voiceStatus")).toContainText("Listening");
    await page
        .locator("#prompterProgress")
        .evaluate((bar) => bar.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true })));
    const worker = page.workers()[0];
    await expect.poll(() => worker.evaluate(() => tracker.cursor), { timeout: 10000 }).toBeGreaterThan(100);
    await page.locator("#restart").evaluate((b) => b.click());
    await expect.poll(() => position(frame)).toBeGreaterThan(-5);
    await expect.poll(() => worker.evaluate(() => tracker.cursor), { timeout: 10000 }).toBeLessThan(5);
    await page.click("#voiceStatus");
    await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/);
    expect(await page.evaluate(() => micTrack.readyState)).toBe("ended");
    await page.locator("#closeIt").evaluate((b) => b.click());
    await expect(page.locator("#voiceStatus")).toBeHidden();
});
