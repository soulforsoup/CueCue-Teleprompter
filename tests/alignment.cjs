const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Tracker, tokens } = vm.runInNewContext(
    fs.readFileSync(require.resolve("../voice/align.js"), "utf8") + ";({Tracker,tokens})"
);
const track = (s) => new Tracker(s.split(" "));

test("speech equivalents use the same script vocabulary", () => {
    for (const [written, spoken] of [
        ["I'm sure we’ll grow 20%", "i am sure we will grow twenty percent"],
        ["S$1,200.50", "one thousand two hundred dollars fifty cents"],
        ["31st Dec 2026", "thirty first december twenty twenty six"],
        ["Our C.E.O. and CFO", "our c e o and c f o"],
        ["FY2026", "f y two thousand twenty six"],
        ["we can't wait", "we cannot wait"]
    ])
        assert.deepEqual(tokens(written), tokens(spoken));
});
test("partial revisions and fillers do not duplicate travel", () => {
    const t = track("welcome to our annual meeting in Singapore with the leadership team");
    assert.equal(t.match("um welcome to our ann"), 2);
    assert.equal(t.match("welcome to our annual meeting lah"), 4);
    assert.equal(t.match("welcome to our annual meeting"), undefined);
    assert.equal(t.match("welcome to our anual meeting in singapore"), 6);
    assert.equal(t.match("annual meeting in singapore with the leadership team"), 10);
});
test("a conversation and a stray matching word cannot advance the cursor", () => {
    const t = track("good morning to everyone thank you for joining us today to celebrate our progress");
    assert.equal(t.match("good morning to everyone thank you"), 5);
    assert.equal(t.match("good morning to everyone thank you weather looks strange today"), undefined);
    assert.equal(t.match("is it raining outside"), undefined);
    assert.equal(t.match("outside for joining us today"), 9);
});
test("repeated words and sentences keep the nearest position", () => {
    const t = track("welcome to the company welcome to the company we are going home");
    assert.equal(t.match("welcome to the company"), 3);
    assert.equal(t.match("welcome to the company welcome to the company"), 7);
    assert.equal(t.match("welcome to the company we we are"), 9);
});
test("long skip, restart and manual reposition need new evidence", () => {
    const t = track(
        "the town council is in charge of the project " +
            "text ".repeat(30000) +
            "welcome back dear friends to our annual general meeting"
    );
    assert.equal(t.match("the town council"), 2);
    assert.equal(t.match("welcome back dear friends"), undefined);
    assert.equal(t.match("welcome back dear friends to our"), 30014);
    assert.equal(t.match("the town council is"), undefined);
    assert.equal(t.match("the town council is in charge"), 5);
    t.reset(30010);
    assert.equal(t.match("welcome back dear friends"), 30012);
});
test("batched recognition can recover on a unique full sentence", () => {
    const t = track(
        "Good morning everyone Thank you for joining us today We are here to share our plans for the future Our company continues to grow across the world"
    );
    assert.equal(t.match("thank you for joining us today we are here to share our plans for a few"), 16);
    assert.equal(
        t.match("here to share our plans for the future our company continued to roll across the world"),
        26
    );
});

test("common words alone do not move the script", () => {
    const t = track("welcome back to the annual meeting of the regional council");
    assert.equal(t.match("to the"), undefined);
    assert.equal(t.match("of the"), undefined);
    assert.equal(t.match("to the annual meeting"), 5);
});

const { Tracker: Aligner, hanTokens } = vm.runInNewContext(
    fs.readFileSync(require.resolve("../voice/align.js"), "utf8") + ";({Tracker,hanTokens})"
);
const mandarin = (s) => new Aligner(s.match(/\p{Script=Han}[^\s\p{L}\p{N}]*|[^\s\p{Script=Han}]+/gu), "zh-Hans");
const speech =
    "各位同事早上好，感谢大家参加今天的年度大会。今年我们的港口处理了超过九千万个集装箱。" +
    "这个成绩属于码头、堆场和办公室里的每一个团队。我们还开设了两个新码头，培训了四百名年轻工程师。";

test("Mandarin numbers and mixed text are compared as they are read", () => {
    for (const [written, spoken] of [
        ["培训了400名", "培训了四百名"],
        ["2026年增长20%", "二零二六年增长百分之二十"],
        ["1,200万元", "一千二百万元"],
        ["3.5小时，205人", "三点五小时 两百零五人"],
        ["我们的CEO说", "我们的 CEO 说"],
        ["兩萬個", "两万個"]
    ])
        assert.deepEqual([...hanTokens(written)], [...hanTokens(spoken)]);
});
test("Mandarin follows, ignores ad-libs and finds the place again", () => {
    const t = mandarin(speech);
    assert.equal(t.match("各位同事早上好"), 6);
    assert.equal(t.match("各位同事，早上好！感谢大家参加"), 12);
    assert.equal(t.match("感谢大家参加，不好意思可以大声一点吗"), undefined);
    assert.equal(t.match("今天天气真不错"), undefined);
    assert.equal(t.match("感谢大家参加今天的年度大会"), 19);
    const end = t.match("我们还开设了两个新码头，培训了400名年轻工程师");
    assert.equal(t.script[t.cursor].w, "师");
    assert.ok(end > 75);
    t.match("各位同事早上好，感谢大家参加今天的年度大会");
    assert.equal(t.cursor, 19);
});

const Motion = vm.runInNewContext(fs.readFileSync(require.resolve("../js/voice.motion.js"), "utf8") + ";VoiceMotion");
test("the scroll is continuous between updates, never goes back and stops in silence", () => {
    const m = new Motion(0, 0);
    let now = 0, place = 0, still = 0, frames = 0;
    for (let i = 1; i <= 20; i++) {
        m.hear(i * 15, now); // A word or two, at uneven intervals.
        const until = now + (i % 2 ? 0.4 : 0.9);
        for (; now < until; now += 1 / 60) {
            const next = m.step(now);
            assert.ok(next >= place);
            if (i > 4) {
                frames++;
                still += (next - place) * 60 < 3;
            }
            place = next;
        }
    }
    assert.ok(still / frames < 0.02);
    for (let i = 0; i < 600; i++, now += 1 / 60) m.step(now);
    assert.ok(m.settled(now));
    assert.ok(m.place - 300 < 60);
});
test("going back to an earlier line scrolls back", () => {
    const m = new Motion(600, 0);
    m.hear(600, 0);
    m.hear(120, 1);
    for (let now = 1; now < 6; now += 1 / 60) m.step(now);
    assert.ok(Math.abs(m.place - 120) < 2);
});

const { wakeRequest, navigate } = vm.runInNewContext(
    fs.readFileSync(require.resolve("../voice/commands.js"), "utf8") + ";({wakeRequest,navigate})"
);
test("commands require the wake phrase and tolerate recognition variants", () => {
    assert.equal(wakeRequest("go to the start"), null);
    assert.equal(wakeRequest("my computer, pause"), null);
    assert.equal(wakeRequest("Hey, computer, go to the start."), "go to the start");
    assert.equal(wakeRequest("Hey Q."), "");
    assert.equal(wakeRequest("Hey, cue, pause."), "pause");
    assert.equal(wakeRequest("Hey, cucu, go to the start."), "go to the start");
    assert.equal(wakeRequest("Hey, QQ, go to the start!"), "go to the start");
    assert.equal(wakeRequest("Hey CueCue, let's start over"), "lets start over");
    assert.equal(wakeRequest("嘿 QQ，回到开头", true), "回到开头");
});
test("relative moves, headings, markers and phrase ambiguity", () => {
    const t = track("welcome home on the road welcome home on the coast conclusion final remarks");
    const layout = { paragraphs: [0, 5, 10], sections: [10], markers: [1, 4, 9] };
    const command = text => navigate(text, t, layout);
    t.reset(7);
    assert.equal(command("i wanna go to the start").index, 0);
    assert.equal(command("can we do that paragraph again").index, 5);
    assert.equal(command("skip this section").index, 10);
    assert.equal(command("take me to the conclusion").index, 10);
    assert.equal(command("start from on the coast").index, 7);
    assert.ok(command("start from welcome home").error);
    assert.ok(command("go to marker twelve").error);
    assert.equal(command("go to marker three").index, 9);
    assert.equal(command("pause").playing, false);
    assert.equal(command("continue").playing, true);
    t.reset(11);
    assert.equal(command("go back two paragraphs").index, 0);
    assert.equal(command("下一段").index, undefined);
    assert.equal(command("回到开头").index, 0);
    assert.equal(command("继续").playing, true);
    assert.equal(navigate("跳到年度大会", mandarin(speech), layout).index, 16);
});
test("unique combinations of frequent words recover without a rare anchor", () => {
    const t = track("red ".repeat(60) + "blue ".repeat(60) + "green ".repeat(60) +
        "red blue green red blue gold " + "gold ".repeat(100));
    assert.equal(t.match("blue green red blue gold", true), undefined);
    assert.equal(t.match("blue green red blue gold"), 185);
    assert.equal(t.confident, true);
});
test("phonetic variants help a phrase but cannot move the cursor alone", () => {
    const t = track("we read the night sky");
    assert.equal(t.match("nite"), undefined);
    assert.equal(t.match("we read the nite"), 3);
});
test("confident motion closes the gap faster", () => {
    const move = confident => {
        const m = new Motion(0, 0);
        m.hear(50, 0, confident);
        return m.step(0.1);
    };
    assert.ok(move(true) > move(false));
});

test("whole-script destinations, percentages and numbered locations", () => {
    const t = track("zero one two three four five six seven eight nine ten eleven twelve");
    const layout = { paragraphs: [0, 3, 6, 9], sections: [0, 6], markers: [4, 8, 12] };
    t.reset(7);
    for (const [instruction, index] of [
        ["go to the end", 12], ["take me to the bottom of the script", 12],
        ["go to the middle", 6], ["jump to the halfway point", 6],
        ["go to the beginning", 0], ["from the top", 0],
        ["jump to 25%", 3], ["skip to seventy five percent", 9],
        ["go to paragraph number three", 6], ["go to the last paragraph", 9],
        ["next marker", 8], ["previous section", 0], ["go back a paragraph", 3],
        ["go to section two", 6], ["skip forward two markers", 12]
    ]) {
        const q = wakeRequest("Hey computer, " + instruction);
        assert.equal(navigate(q, t, layout).index, index, instruction);
    }
    assert.ok(navigate("go to 110 percent", t, layout).error);
    assert.ok(navigate("go to paragraph 13", t, layout).error);
    assert.equal(navigate("跳到中间", t, layout).index, 6);
    assert.equal(navigate("跳到结尾", t, layout).index, 12);
    assert.equal(navigate("go to the end", track(""), layout).index, undefined);
});

test("a recognition burst ramps up and down with bounded acceleration at different refresh rates", () => {
    for (const hz of [30, 60, 120]) {
        const m = new Motion(0, 0);
        m.line = 80;
        m.hear(3 * m.line, 0);
        let peak = 0;
        for (let frame = 1; frame <= hz * 5; frame++) {
            const before = m.speed;
            m.step(frame / hz);
            assert.ok(Math.abs(m.speed - before) * hz <= 5 * m.line + 0.001);
            assert.ok(m.speed >= 0 && m.speed <= 2.4 * m.line);
            peak = Math.max(peak, m.speed);
        }
        assert.ok(peak > m.line && m.settled(5));
        assert.ok(Math.abs(m.place - m.target) < 0.1 * m.line);
    }
});
