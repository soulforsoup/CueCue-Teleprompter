// CueCue, 2027-01-01. SPDX-License-Identifier: GPL-3.0-or-later
// Deliberately small grammar. Never evaluate recognized text as a DOM selector.
"use strict";

function commandText(text, han) {
    const clean = text.toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return han ? clean.replace(/\s/g, "") : clean;
}

function wakeRequest(text, han) {
    const clean = commandText(text, han);
    // TinyASR sometimes merges the repeated syllable or writes it as one Q.
    // Keep the greeting mandatory and consume the longest spelling first.
    const wake = han ? /(?:嘿|嗨|hey)\s*(?:q\s*q+|扣扣|球球|cue\s*cue)/g
        : /\bhey (?:(?:cue|queue|q)(?: ?(?:cue|queue|q)){0,2}|cucu|cuckoo|computer)\b/g;
    const parts = clean.split(wake);
    if (parts.length === 1) return null;
    return parts.at(-1).trim();
}

function countOf(text) {
    if (/^\d{1,4}$/.test(text)) return Number(text);
    if (text && /^[一二两兩三四五六七八九十]$/.test(text))
        return "〇一二三四五六七八九十".indexOf(text.replace(/[两兩]/, "二"));
    return "zero one two three four five six seven eight nine ten".split(" ").indexOf(text);
}

function navigate(request, tracker, layout) {
    const { paragraphs, sections, markers } = layout;
    const { script, tokens } = tracker;
    const here = script[tracker.cursor]?.i ?? 0;
    const jump = index => Number.isInteger(index) ? { index } : { error: "No destination" };
    const q = request.replace(/^(?:please |can we |could you |can you )/, "")
        .replace(/^i (?:wanna|want to|would like to) /, "").replace(/ please$/, "").replace(/^请|^請/, "");
    if (/^(pause|hold on|暂停|暫停)$/.test(q)) return { playing: false };
    if (/^(continue|resume|keep going|继续|繼續)$/.test(q)) return { playing: true };
    if (/^(?:(?:lets )?start over|restart|(?:go |take me |jump |skip )?(?:back )?to (?:the )?(?:start|beginning|top)|从头开始|從頭開始|回到开头|回到開頭|重新开始|重新開始)$/.test(q))
        return jump(0);
    if (/^(?:skip (?:this |the )?section|(?:go to (?:the )?)?next section|下一节|下一節|下一部分)$/.test(q))
        return jump(sections.find(i => i > here));
    const p = paragraphs.findLastIndex(i => i <= here);
    if (/^(?:take that again|(?:do |read )?(?:that|this)(?: paragraph)? again|repeat (?:this |the )?paragraph|再来一次|再來一次|重读本段|重讀本段)$/.test(q))
        return jump(paragraphs[p]);
    const relative = q.match(/^(?:go |skip )?(back|forward|previous|next)(?: (\w+))? paragraphs?$/)
        || q.match(/^(上|下|往前|往后|往後)(.*?)段$/);
    if (relative) {
        const n = relative[2] ? countOf(relative[2]) : 1;
        const back = /^(back|previous|上|往前)$/.test(relative[1]);
        return jump(n > 0 ? paragraphs[Math.max(0, p + (back ? -n : n))] : undefined);
    }
    const target = q.match(/^(?:(?:go|jump|skip|take me)(?: back)? to|start (?:from|at)) (.+)$/)
        || q.match(/^(?:跳到|前往|回到|转到|轉到)(.+)$/) || q.match(/^从(.+)开始$/) || q.match(/^從(.+)開始$/);
    if (!target) return { error: "Try another command" };
    const name = target[1];
    const marker = name.match(/^(?:the )?marker (.+)$/) || name.match(/^(?:标记|標記)(.+)$/);
    if (marker) {
        const n = countOf(marker[1]);
        return jump(n > 0 ? markers[n - 1] : undefined);
    }
    // Prefer a heading or marked phrase. A duplicate elsewhere in the body
    // must not make a named heading impossible to select.
    const named = new Set([...sections, ...markers]);
    function locate(phrase) {
        const words = tokens(phrase);
        if (!words.length) return;
        let only, heading, count = 0, titles = 0;
        for (let i = 0; i < script.length; i++) {
            if (!words.every((w, j) => script[i+j]?.w === w)) continue;
            only = script[i].i;
            count++;
            if (named.has(only)) {
                heading = only;
                titles++;
            }
        }
        if (titles === 1) return jump(heading);
        if (count) return count === 1 ? jump(only) : { error: "Several matches · Say more words" };
    }
    return locate(name) || (name.startsWith("the ") && locate(name.slice(4))) || jump();
}
