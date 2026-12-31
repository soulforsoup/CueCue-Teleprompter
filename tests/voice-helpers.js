const { expect, longScript } = require("./helpers");
const speech =
    "<p>Good morning everyone.</p><p>Thank you for joining us today.</p><p>We are here to <strong>share</strong> our plans for the future.</p><p>Our company continues to grow across the world.</p>" +
    longScript;

async function install(page) {
    await page.click("#followVoice");
    await expect(page.locator("#voiceDialog")).toContainText("41.");
    await page.click("#voiceDownload");
    await expect(page.locator("#followVoice")).toBeChecked({ timeout: 20000 });
}

module.exports = { speech, install };
