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

// The controls hide by themselves.
async function press(page, button) {
    await expect(page.locator(button)).toBeEnabled();
    await page.locator(button).evaluate((b) => b.click());
}

test("the controls switch between speed, voice and languages while prompting", async ({ page }) => {
    test.setTimeout(90000);
    await open(page, [{ name: "Speech", data: speech }]);
    await page.evaluate(() => {
        const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        window.microphones = 0;
        navigator.mediaDevices.getUserMedia = (options) => {
            microphones++;
            return get(options).then((stream) => (window.micTrack = stream.getAudioTracks()[0]) && stream);
        };
    });
    await page.click("#promptIt");
    const frame = page.frameLocator("#teleprompterframe");
    await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/, { timeout: 15000 });
    await expect(page.locator("#useSpeed")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#spokenLanguage")).toBeHidden();

    // Not installed yet: it keeps scrolling at its speed if the download is refused.
    await press(page, "#useVoice");
    await expect(page.locator("#voiceDialog")).toContainText("English speech engine");
    await page.click("#voiceCancel");
    await expect(page.locator("#useSpeed")).toHaveAttribute("aria-pressed", "true");
    const y = await position(frame);
    await expect.poll(() => position(frame)).toBeLessThan(y - 5);
    expect(await page.evaluate(() => microphones)).toBe(0);

    await press(page, "#useVoice");
    await page.click("#voiceDownload");
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 20000 });
    await expect(page.locator("#useVoice")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#slower")).toBeHidden();
    await expect.poll(() => page.workers()[0].evaluate(() => language)).toBe("en");

    // Refusing the other language's download keeps following in this one.
    await press(page, "#speakMandarin");
    await expect(page.locator("#voiceDialog")).toContainText("Mandarin speech engine");
    await page.click("#voiceCancel");
    await expect(page.locator("#speakEnglish")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#voiceStatus")).toContainText(/Listening|Read/);

    await press(page, "#speakMandarin");
    await page.click("#voiceDownload");
    await expect(page.locator("#speakMandarin")).toHaveAttribute("aria-pressed", "true", { timeout: 20000 });
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 20000 });
    await expect.poll(() => page.workers().at(-1).evaluate(() => language)).toBe("zh-Hans");
    expect(page.workers().length).toBe(1);

    await press(page, "#speakEnglish");
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 20000 });
    // It asked for the microphone once, and it's still on.
    expect(await page.evaluate(() => [microphones, micTrack.readyState])).toEqual([1, "live"]);

    await press(page, "#useSpeed");
    await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/);
    expect(await page.evaluate(() => micTrack.readyState)).toBe("ended");
    const before = await position(frame);
    await expect.poll(() => position(frame)).toBeLessThan(before - 5);
});

test("switching to voice halfway follows from there", async ({ page }) => {
    test.setTimeout(60000);
    await open(page, [{ name: "Speech", data: speech }]);
    await install(page);
    await page.click("#followVoice"); // Off, but installed.
    await page.click("#promptIt");
    const frame = page.frameLocator("#teleprompterframe");
    await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/, { timeout: 15000 });
    await press(page, "#useVoice");
    await expect(page.locator("#voiceStatus")).toContainText("Listening", { timeout: 15000 });
    await expect.poll(() => page.workers()[0].evaluate(() => tracker.cursor), { timeout: 20000 }).toBeGreaterThanOrEqual(23);
    await expect(frame.locator(".prompt")).toBeVisible();
});

test("offline commands seek by heading and marker, pause, and resume", async ({ page, context }) => {
    test.setTimeout(60000);
    const data = speech + '<h2>Closing remarks</h2><p>Our <a class="marker" id="z">final message</a></p>' + speech;
    await open(page, [{ name: "Navigation", data }]);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await install(page);
    await expect(page.locator("#voiceCommands")).not.toBeChecked();
    await page.check("#voiceCommands");
    await context.setOffline(true);
    await page.reload();
    await ready(page);
    await expect(page.locator("#voiceCommands")).toBeChecked();
    await page.click("#promptIt");
    const status = page.locator("#voiceStatus");
    await expect(status).toContainText("Listening", { timeout: 15000 });
    const worker = page.workers()[0];
    const frame = page.frameLocator("#teleprompterframe");
    const licenses = await page.evaluate(async () => Promise.all(
        ["TinyASR", "Silero"].map(async name => (await fetch("voice/LICENSE-" + name)).text())
    ));
    expect(licenses[0]).toContain("Apache License");
    expect(licenses[1]).toContain("Silero Team");
    const requests = [];
    context.on("request", r => requests.push(r.url()));
    // Keep capture, worker, and UI real. Substitute deterministic ASR events.
    await worker.evaluate(() => {
        self.queue = [];
        feed = () => queue.splice(0);
    });
    const speak = text => worker.evaluate(t => {
        queue.push({ type: "commit", words: [{ text: t, start: now, end: now + 0.1 }] });
    }, text);
    const initial = await position(frame);
    await expect(status).toContainText("Commands on");
    await speak("Hey computer.");
    await expect(status).toContainText("Say a command");
    await speak("Pause.");

    await expect(status).toContainText("Mic on");
    await speak("Hey computer, go to the end");
    await expect.poll(() => worker.evaluate(() => tracker.cursor)).toBe(
        await worker.evaluate(() => tracker.starts.at(-1))
    );
    const lastLine = frame.locator(".prompt p").last();
    await expect.poll(() => lastLine.evaluate(p => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const line = Array.from(range.getClientRects()).at(-1);
        return Math.abs(line.top + line.height / 2 - innerHeight / 2);
    })).toBeLessThan(5);
    const bottom = await position(frame);
    await speak("Hey computer, go to the middle");
    await expect.poll(() => worker.evaluate(() => tracker.cursor)).toBe(
        await worker.evaluate(() => tracker.starts[tracker.script[Math.round((tracker.script.length-1)/2)].i])
    );
    await expect.poll(() => position(frame)).toBeGreaterThan(bottom + 500);
    expect(await position(frame)).toBeLessThan(initial - 500);
    // The middle may already be on this heading. Wait for the command
    // to complete before inserting a second utterance into the audio block.
    const previousEpoch = await worker.evaluate(() => epoch);
    await speak("Hey Cue Cue, go to the closing remarks");
    await expect.poll(() => worker.evaluate(() => epoch)).toBeGreaterThan(previousEpoch);
    expect(await worker.evaluate(() => tracker.script[tracker.cursor].w)).toBe("closing");
    await speak("Hey QQ, go to marker one");
    await expect.poll(() => worker.evaluate(() => tracker.script[tracker.cursor].w)).toBe("final");
    await speak("Hey CueCue, I wanna go to the start");
    await expect.poll(() => worker.evaluate(() => tracker.cursor)).toBe(0);
    await expect.poll(() => position(frame)).toBeGreaterThan(initial - 100);
    await speak("Hey Q.");
    await expect(status).toContainText("Say a command");
    await expect(status).not.toContainText("Say a command", { timeout: 9000 });
    await speak("Continue");
    await expect.poll(() => worker.evaluate(() => queue.length)).toBe(0);
    expect(await worker.evaluate(() => paused)).toBe(true);
    await speak("Hey computer, continue.");
    await expect(status).toContainText("Listening");
    await expect.poll(() => worker.evaluate(() => paused)).toBe(false);
    expect(requests).toEqual([]);
});
