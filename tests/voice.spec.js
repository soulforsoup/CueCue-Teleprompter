const { test, expect, open } = require("./helpers");
const { speech, mandarin, install } = require("./voice-helpers");

test("voice is opt-in, cancellable, verified and reusable", async ({ page }) => {
    test.setTimeout(60000);
    let requests = 0;
    page.on("request", (r) => {
        if (r.url().includes("/voice/")) requests++;
    });
    await open(page, [{ name: "Speech", data: speech }]);
    await expect(page.locator("#followVoice")).not.toBeChecked();
    await page.click("#followVoice");
    await page.click("#voiceCancel");
    expect(requests).toBe(0);
    await page.click("#followVoice");
    await page.click("#voiceDownload");
    await page.click("#voiceCancel");
    await expect(page.locator("#followVoice")).not.toBeChecked();
    await install(page);
    await expect(page.locator("#speed")).toBeDisabled();
    const runtimes = await page.evaluate(async () => {
        const cache = await caches.open("cuecue-voice-en");
        return (await cache.keys()).filter(r => r.url.endsWith(".wasm")).length;
    });
    expect(runtimes).toBe(1);
    await page.click("#followVoice");
    const n = requests;
    await page.click("#followVoice");
    await expect(page.locator("#followVoice")).toBeChecked();
    expect(requests).toBe(n);
    await page.click("#followVoice");
    await page.evaluate(async () =>
        (await caches.open("cuecue-voice-en")).put("voice/en-01", new Response("bad"))
    );
    await page.click("#followVoice");
    await expect(page.locator("#voiceDialog")).toBeVisible();
});

test("denied microphone returns to speed without requesting it at install", async ({ page }) => {
    test.setTimeout(60000);
    await open(page, [{ name: "Speech", data: speech }]);
    await page.evaluate(() => {
        window.calls = 0;
        Object.defineProperty(navigator, "mediaDevices", {
            value: {
                getUserMedia: async () => {
                    window.calls++;
                    throw new DOMException("Denied", "NotAllowedError");
                }
            }
        });
    });
    await install(page);
    expect(await page.evaluate(() => window.calls)).toBe(0);
    await page.click("#promptIt");
    await expect(page.locator("#voiceStatus")).toContainText("Allow microphone");
    await expect(page.locator("#prompterTime")).toHaveText(/^\d+:\d\d$/);
    expect(await page.evaluate(() => window.calls)).toBe(1);
});

test("TinyASR worker aligns spoken audio with the script", async ({ page }) => {
    test.setTimeout(90000);
    await open(page, [{ name: "Speech", data: speech }]);
    await install(page);
    const positions = await page.evaluate(async () => {
        const cache = await caches.open("cuecue-voice-en");
        const [wasm, vad, ...parts] = await Promise.all(
            voiceFiles("en").slice(0, 4).map(async ([name]) => (await cache.match("voice/" + name)).arrayBuffer())
        );
        const wav = await (await fetch("tests/fixtures/voice.wav")).arrayBuffer();
        const samples = Float32Array.from(new Int16Array(wav, 44), (v) => v / 32768);
        const worker = new Worker("voice/worker.js");
        return new Promise((resolve, reject) => {
            const found = [];
            let offset = 0;
            worker.onerror = () => reject(Error("Worker failed"));
            worker.onmessage = ({ data }) => {
                if (data.failed) return reject(Error("Inference failed"));
                if (data.ready)
                    worker.postMessage({
                        words: document.querySelector("#prompt").innerText.split(/\s+/),
                        index: 0,
                        epoch: 1
                    });
                if (data.index !== undefined) found.push(data.index);
                if (data.ready || data.ack) {
                    if (offset >= samples.length) {
                        worker.terminate();
                        resolve(found);
                        return;
                    }
                    worker.postMessage({ samples: samples.slice(offset, offset + 1600), epoch: 1 });
                    offset += 1600;
                }
            };
            worker.postMessage({ wasm, vad, parts, language: "en" }, [wasm, vad, ...parts]);
        });
    });
    // TinyASR can switch to batched results under load.
    expect(positions.length).toBeGreaterThan(0);
    expect(positions.at(-1)).toBeGreaterThanOrEqual(23);
    expect(Math.max(...positions)).toBeLessThan(27);
});

test("voice download rejects wrong bytes and can retry", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Exercise the integrity failure and retry once");
    test.setTimeout(60000);
    await open(page, [{ name: "Speech", data: speech }]);
    await page.evaluate(() => {
        const network = window.fetch;
        window.fetch = async (...args) => {
            const response = await network(...args);
            if (String(args[0]).endsWith(".wasm")) {
                window.fetch = network;
                const bytes = new Uint8Array(await response.arrayBuffer());
                bytes[100] ^= 1;
                return new Response(bytes);
            }
            return response;
        };
    });
    await page.click("#followVoice");
    await page.click("#voiceDownload");
    await expect(page.locator("#voiceDownload")).toHaveText("Retry");
    await expect(page.locator("#followVoice")).not.toBeChecked();
    expect(await page.evaluate(async () => Boolean(await caches.match("voice/"+voiceFiles("en")[0][0])))).toBe(false);
    await page.click("#voiceDownload");
    await expect(page.locator("#followVoice")).toBeChecked({ timeout: 20000 });
});

test("Mandarin has its own download, and keeps the choice", async ({ page }) => {
    test.setTimeout(60000);
    await open(page, [{ name: "Speech", data: mandarin }]);
    await install(page);
    await page.selectOption("#voiceLanguage", "zh");
    await expect(page.locator("#voiceDialog")).toContainText("Mandarin speech engine (53.0 MB)");
    await page.click("#voiceCancel");
    await expect(page.locator("#followVoice")).not.toBeChecked();
    await page.click("#followVoice");
    await page.click("#voiceDownload");
    await expect(page.locator("#followVoice")).toBeChecked({ timeout: 20000 });
    await page.reload();
    await expect(page.locator("#voiceLanguage")).toHaveValue("zh");
    await expect(page.locator("#followVoice")).toBeChecked();
    // Going back doesn't download English again.
    await page.selectOption("#voiceLanguage", "en");
    await expect(page.locator("#followVoice")).toBeChecked();
    await expect(page.locator("#voiceDialog")).toBeHidden();
});
