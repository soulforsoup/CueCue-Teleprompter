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
