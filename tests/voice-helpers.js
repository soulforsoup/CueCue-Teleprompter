const { expect, longScript } = require("./helpers");
const speech =
    "<p>Good morning everyone.</p><p>Thank you for joining us today.</p><p>We are here to <strong>share</strong> our plans for the future.</p><p>Our company continues to grow across the world.</p>" +
    longScript;

async function install(page, size = "41.") {
    await page.click("#followVoice");
    await expect(page.locator("#voiceDialog")).toContainText(size);
    await page.click("#voiceDownload");
    await expect(page.locator("#followVoice")).toBeChecked({ timeout: 20000 });
}

const mandarin =
    "<p>各位同事早上好，感谢大家参加今天的年度大会。</p><p>今年我们的港口处理了超过九千万个集装箱。</p><p>这个成绩属于码头、堆场和办公室里的每一个团队。</p><p>我们还开设了两个新码头，培训了四百名年轻工程师。</p>" +
    longScript;

module.exports = { speech, mandarin, install };
