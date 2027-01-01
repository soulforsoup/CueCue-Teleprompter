// CueCue, 2027-01-01. SPDX-License-Identifier: GPL-3.0-or-later
// Deliberately small grammar. Never evaluate recognized text as a DOM selector.
"use strict";

function commandText(text, han) {
    const clean = text.toLowerCase().replace(/%/g, " percent ").replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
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
    if (text === "a" || text === "an") return 1;
    if (text === "one hundred") return 100;
    const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
    const [ten, one] = text.split(" ");
    const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ").indexOf(ten);
    if (tens < 0) return units.indexOf(text);
    const n = one ? units.indexOf(one) : 0;
    return n < 0 || n > 9 ? -1 : (tens + 2) * 10 + n;
}

function navigate(request, tracker, layout) {
    const { paragraphs, sections, markers } = layout;
    const { script, tokens } = tracker;
    const here = script[tracker.cursor]?.i ?? 0;
    const jump = index => Number.isInteger(index) ? { index } : { error: "No destination" };
    const q = request.replace(/^(?:please |can we |could you |can you |would you )/, "")
        .replace(/^i (?:wanna|want to|would like to) /, "").replace(/^please | please$/g, "").replace(/^请|^請/, "");
    if (/^(pause|stop|hold on|wait|pause scrolling|stop scrolling|暂停|暫停|停一下)$/.test(q)) return { playing: false };
    if (/^(continue|resume|play|keep going|carry on|start scrolling|继续|繼續)$/.test(q)) return { playing: true };

    // Resolve positions in script words, independent of wrapping on each screen.
    // Quoted text after "start from" remains available for literal phrase search.
    const to = q.replace(/^(?:(?:go|move|jump|skip|scroll|take me|bring me)(?: back)? |back )?to (?:the )?/, "")
        .replace(/^(?:跳到|前往|回到|转到|轉到)/, "");
    const place = to.replace(/ of (?:the |my )?(?:script|text|speech)$/, "");
    const at = fraction => jump(script[Math.round((script.length - 1) * fraction)]?.i);
    if (/^(?:(?:lets )?start over|restart|start again|start|beginning|top|from the top|从头开始|從頭開始|开头|開頭|重新开始|重新開始)$/.test(place))
        return jump(0);
    if (/^(end|bottom|finish|very end|end of script|结尾|結尾|最后|最後|末尾)$/.test(place)) return at(1);
    if (/^(middle|center|centre|half ?way(?: point)?|mid ?point|中间|中間|一半)$/.test(place)) return at(0.5);
    if (/^(?:a |one )?quarter(?: of the way)?$/.test(place)) return at(0.25);
    if (/^three quarters(?: of the way)?$/.test(place)) return at(0.75);
    const percent = place.match(/^([\w]+(?: \w+)?) (?:percent|per cent)$/);
    if (percent) {
        const value = countOf(percent[1]);
        return value >= 0 && value <= 100 ? at(value / 100) : jump();
    }

    const groups = { paragraph: paragraphs, section: sections, heading: sections, marker: markers };
    const direct = to.match(/^(paragraph|section|heading|marker) (?:number )?([\w]+(?: \w+)?)$/);
    if (direct) {
        const n = countOf(direct[2]);
        if (n >= 0) return jump(groups[direct[1]][n - 1]);
    }
    const namedPosition = to.match(/^(first|last|next|previous|current|this) (paragraph|section|heading|marker)$/);
    if (namedPosition) {
        const [, which, group] = namedPosition, list = groups[group];
        const i = list.findLastIndex(v => v <= here);
        const positions = { first: 0, last: list.length - 1, next: i + 1, previous: i - 1, current: i, this: i };
        return jump(list[positions[which]]);
    }
    if (/^(?:skip (?:this |the )?section|下一节|下一節|下一部分)$/.test(q))
        return jump(sections.find(i => i > here));
    const p = paragraphs.findLastIndex(i => i <= here);
    if (/^(?:take that again|(?:do |read )?(?:that|this)(?: paragraph)? again|repeat(?: (?:this |the )?paragraph)?|start (?:this |the )?paragraph over|再来一次|再來一次|重读本段|重讀本段)$/.test(q))
        return jump(paragraphs[p]);
    const relative = q.match(/^(?:(?:go|skip|move|jump|scroll) )?(back|backwards|forward|forwards|up|down|previous|next)(?: (\w+))? (paragraph|section|heading|marker)s?$/)
        || q.match(/^(上|下|往前|往后|往後)(.*?)段$/);
    if (relative) {
        const list = groups[relative[3]] || paragraphs;
        const i = list.findLastIndex(v => v <= here);
        const n = relative[2] ? countOf(relative[2]) : 1;
        const back = /^(back|backwards|previous|up|上|往前)$/.test(relative[1]);
        return jump(n > 0 ? list[Math.max(0, i + (back ? -n : n))] : undefined);
    }
    const target = q.match(/^(?:(?:go|jump|skip|take me|move|scroll)(?: back)? to|start (?:from|at)|find) (.+)$/)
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
