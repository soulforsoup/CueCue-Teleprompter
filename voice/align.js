// Normalization for English and Mandarin. Each expanded token still points to its original screen word.
const small =
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
        " "
    );
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function number(n) {
    if (n < 20) return small[n];
    for (const [unit, name] of [
        [1e9, "billion"],
        [1e6, "million"],
        [1000, "thousand"],
        [100, "hundred"],
        [10, ""]
    ]) {
        if (n >= unit) {
            const prefix = name ? number(Math.floor(n / unit)) + " " + name : tens[Math.floor(n / unit)];
            return prefix + (n % unit ? " " + number(n % unit) : "");
        }
    }
}

const aliases = new Map(
    Object.entries({
        "i'm": "i am",
        "can't": "can not",
        cannot: "can not",
        "won't": "will not",
        "it's": "it is",
        "let's": "let us",
        "that's": "that is",
        "we're": "we are",
        "they're": "they are",
        "you're": "you are",
        dollar: "dollars",
        cent: "cents",
        mr: "mister",
        dr: "doctor",
        ltd: "limited",
        corp: "corporation",
        sg: "singapore",
        first: "one",
        second: "two",
        third: "three",
        fifth: "five",
        ninth: "nine",
        twelfth: "twelve",
        eighth: "eight",
        twentieth: "twenty",
        thirtieth: "thirty",
        jan: "january",
        feb: "february",
        mar: "march",
        apr: "april",
        jun: "june",
        jul: "july",
        aug: "august",
        sep: "september",
        oct: "october",
        nov: "november",
        dec: "december"
    })
);
function tokens(raw) {
    const s = raw
        .replace(/([A-Za-z])(?=\d)/g, "$1 ")
        .replace(/(\d)(?=[A-Z])/g, "$1 ")
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .replace(/[’‘]/g, "'")
        .replace(/(\d),(?=\d)/g, "$1")
        .replace(/\b(?:[A-Za-z]\.){2,}/g, (m) => m.replaceAll(".", ""))
        .replace(/\b[A-Z]{2,5}\b/g, (m) =>
            /^(CEO|CFO|COO|CTO|AI|GDP|FY|KPI|ROI|USD|SGD|HR|IT)$/.test(m) ? m.split("").join(" ") : m
        )
        .toLowerCase()
        .replace(
            /s?\$(\d+)(?:\.(\d{2})\b)?/g,
            (_, n, cents) => n + " dollars" + (+cents ? " " + cents + " cents" : "")
        )
        .replace(/£(\d+)/g, "$1 pounds")
        .replace(/€(\d+)/g, "$1 euros")
        .replace(/%/g, " percent ")
        .replace(/&/g, " and ")
        .replace(
            /\b(\d{1,12})(?:\.(\d+))?(?:st|nd|rd|th)?\b/g,
            (_, n, f) => number(+n) + (f ? " point " + [...f].map((d) => small[d]).join(" ") : "")
        )
        .split(/[^a-z0-9']+/)
        .map(
            (w) =>
                aliases.get(w) ||
                w
                    .replace(/n't$/, " not")
                    .replace(/'ll$/, " will")
                    .replace(/'ve$/, " have")
                    .replace(/'s$/, "")
                    .replace(
                        /^(four|six|seven|eigh|ten|eleven|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)th$/,
                        "$1"
                    )
        )
        .join(" ");
    return s
        .replace(/\btwenty (twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/g, "two thousand $1")
        .split(/\s+/)
        .filter((w) => w && !/^(um+|uh+|erm+|ah+|lah|leh|lor)$/.test(w));
}

// Mandarin is matched character by character. Characters that sound the same and that recognizers
// mix up, and the two ways to write numbers, count as equal. Traditional numerals too.
const hanAliases = new Map(
    [..."她他它他牠他妳你地的得的再在做作两二兩二〇零萬万億亿點点臺台裏里裡里"].reduce(
        (pairs, c, i, all) => (i % 2 ? pairs : pairs.concat([[c, all[i + 1]]])),
        []
    )
);
const hanDigits = "零一二三四五六七八九";
function hanNumber(n) {
    for (const [unit, name] of [
        [1e8, "亿"],
        [1e4, "万"],
        [1000, "千"],
        [100, "百"],
        [10, "十"]
    ]) {
        if (n >= unit) {
            const rest = n % unit,
                count = Math.floor(n / unit);
            return (
                (unit === 10 && count === 1 ? "" : hanNumber(count)) +
                name +
                (rest ? (rest < unit / 10 ? "零" : "") + hanNumber(rest) : "")
            );
        }
    }
    return hanDigits[n];
}
function hanTokens(raw) {
    const s = raw
        .normalize("NFKC")
        .replace(/(\d),(?=\d)/g, "$1")
        .replace(/(\d+(?:\.\d+)?)%/g, "百分之$1")
        .replace(/\d{1,12}(?:\.\d+)?/g, (m) => {
            const [whole, part] = m.split(".");
            const digits = (d) => [...d].map((c) => hanDigits[c]).join("");
            // Years are read digit by digit.
            return (/^(19|20)\d\d$/.test(m) ? digits(m) : hanNumber(+whole)) + (part ? "点" + digits(part) : "");
        });
    return (s.match(/\p{Script=Han}|[^\s\p{Script=Han}]+/gu) || []).flatMap((part) =>
        /\p{Script=Han}/u.test(part)
            ? /[嗯啊呃哦]/.test(part)
                ? []
                : [hanAliases.get(part) || part]
            : tokens(part)
    );
}

// Limited English sound-alikes only add weak evidence. Never count one
// as an exact word or as the anchor for a distant jump.
function sound(word) {
    return word.replace(/^kn/, "n").replace(/^wr/, "r").replace(/ph/g, "f")
        .replace(/igh/g, "i").replace(/ck/g, "k").replace(/tion$/, "shun")
        .replace(/(.)\1/g, "$1").replace(/e$/, "");
}
function similar(a, b) {
    if (a === b) return 2;
    if (Math.min(a.length, b.length) >= 3 && Math.max(a.length, b.length) >= 5 &&
        a.length !== b.length && Math.abs(a.length - b.length) <= 3 && sound(a) === sound(b)) return 0.9;
    if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return -1.6;
    // One edit, or a common spelling/pronunciation variant.
    if (a.replace(/our/g, "or").replace(/ise/, "ize") === b.replace(/our/g, "or").replace(/ise/, "ize"))
        return 1.3;
    if (a.length > b.length) [a, b] = [b, a];
    let i = 0;
    while (a[i] === b[i]) i++;
    return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1) ? 1 : -1.6;
}

// A character says less than a word, so Mandarin needs more of them as evidence.
const limits = {
    en: { heard: 16, back: 32, ahead: 30, near: 12, behind: 2, close: 6, tail: 3, lag: 2, drift: 0.12,
        few: 2, some: 3, many: 4, score: 4, farScore: 8, strong: 7, strongScore: 13, step: 5, support: 1, seeds: 6 },
    zh: { heard: 28, back: 56, ahead: 52, near: 20, behind: 4, close: 10, tail: 5, lag: 1.2, drift: 0.07,
        few: 3, some: 4, many: 7, score: 5, farScore: 13, strong: 11, strongScore: 20, step: 10, support: 2, seeds: 10 }
};

const common = new Set("的 了 是 在 我 你 他 们 們 这 這 那 有 不 也 就 和 一 个 個 a an and are as at be by for from i in is it of on or that the this to we will with you".split(" "));

// Allow up to two unfinished words at the end of a partial. Track exact hits
// separately so a run of approximate spellings cannot authorize a jump.
class Tracker {
    constructor(words, language = "en") {
        this.han = language.startsWith("zh");
        this.limits = limits[this.han ? "zh" : "en"];
        this.tokens = this.han ? hanTokens : tokens;
        this.script = [];
        this.index = new Map();
        this.starts = [];
        const normalized = new Map();
        words.forEach((word, i) => {
            this.starts.push(this.script.length);
            if (!normalized.has(word)) normalized.set(word, this.tokens(word));
            for (const w of normalized.get(word)) {
                this.script.push({ w, i });
            }
        });
        this.phrases = new Map();
        this.span = this.han ? 6 : 3;
        this.script.forEach(({ w }, i) => {
            if (i + 1 >= this.span) {
                const phrase = this.script.slice(i + 1 - this.span, i + 1).map(t => t.w).join(" ");
                this.phrases.set(phrase, this.phrases.has(phrase) ? -1 : i);
            }
            const key = this.key(w, this.script[i + 1]?.w);
            if (!this.index.has(key)) this.index.set(key, []);
            this.index.get(key).push(i);
        });
        this.reset(0);
    }
    // Single characters are too frequent to find a place with. Pairs aren't.
    key(w, next) {
        return this.han ? w + next : w;
    }
    reset(i) {
        this.cursor = this.starts[i] || 0;
        this.last = "";
        this.pending = null;
        this.misses = 0;
        this.confident = false;
        this.partial = false;
    }
    match(text, partial = false) {
        const limit = this.limits,
            heard = this.tokens(text).slice(-limit.heard),
            key = heard.join(" ");
        if (!key || (key === this.last && (partial || !this.partial))) return;
        const revised = partial && this.partial && !key.startsWith(this.last + " ");
        this.partial = partial;
        this.last = key;
        const script = this.script,
            cursor = this.cursor;
        let best, runner;
        const search = (lo, hi) => {
            lo = Math.max(lo, 0);
            hi = Math.min(hi, script.length);
            const scores = new Float32Array(hi - lo + 1),
                hits = new Uint8Array(scores.length);
            for (let r = 0; r < heard.length; r++) {
                let diagonal = 0,
                    count = 0;
                for (let j = 1; j < scores.length; j++) {
                    const i = lo + j - 1,
                        prev = scores[j],
                        old = hits[j];
                    const sim = similar(heard[r], script[i].w);
                    let score = diagonal + sim,
                        exact = count + Number(sim === 2);
                    if (prev - 1.25 > score) {
                        score = prev - 1.25;
                        exact = old;
                    }
                    if (scores[j - 1] - 1.25 > score) {
                        score = scores[j - 1] - 1.25;
                        exact = hits[j - 1];
                    }
                    if (score <= 0) {
                        score = 0;
                        exact = 0;
                    }
                    scores[j] = score;
                    hits[j] = exact;
                    if (r >= heard.length - limit.tail && sim > 0 && score === diagonal + sim) {
                        const distance = i - cursor,
                            far = distance > limit.near || distance < -limit.behind;
                        const lag = heard.length - 1 - r;
                        const rank =
                            score - limit.lag * lag - Math.min(4, Math.abs(distance) * limit.drift) - (distance < 0 ? 1 : 0);
                        // Two short function words are too easy to overhear.
                        // Require an extra anchor outside the immediate phrase.
                        const weak = common.has(heard[r]) && common.has(heard[r - 1]);
                        const required = far ? limit.many : weak || distance > limit.close ? limit.some : limit.few;
                        if (exact >= required && score >= (far ? limit.farScore : limit.score)) {
                            const candidate = { i, rank, far, exact, score, r };
                            if (!best || rank > best.rank) {
                                if (best && Math.abs(best.i - i) > 3) runner = best;
                                best = candidate;
                            } else if (Math.abs(best.i - i) > 3 && (!runner || rank > runner.rank))
                                runner = candidate;
                        }
                    }
                    diagonal = prev;
                    count = old;
                }
            }
        };
        const scale = 1 + Math.min(2, this.misses);
        search(cursor - limit.back * scale, cursor + limit.ahead * scale);
        // A unique suffix can identify a skip even when every word is common
        // or the previous sentence still dominates the rolling transcript.
        const anchor = this.phrases.get(heard.slice(-this.span).join(" "));
        if (anchor >= 0 && (anchor > cursor + limit.near || anchor < cursor - limit.behind)) {
            let run = 0;
            while (run < heard.length && heard.at(-1-run) === script[anchor-run]?.w) run++;
            const enough = this.han ? 8 : 5;
            if (run >= enough && (!partial || run >= enough + 1 || this.pending !== null &&
                anchor > this.pending && anchor - this.pending <= limit.step) &&
                heard.slice(-run).filter(w => !common.has(w)).length >= 2) {
                this.cursor = anchor;
                this.pending = null;
                this.misses = 0;
                this.confident = true;
                return script[anchor].i;
            }
            search(anchor - limit.heard, anchor + 1);
        }
        if ((!best || best.far || this.misses > 1) && heard.length >= 4) {
            // Bounded recovery, seeded by rare words even in very long scripts.
            let budget = 48;
            for (const w of heard
                .map((w, i) => this.key(w, heard[i + 1]))
                .slice(-limit.seeds)
                .sort(
                    (a, b) => (this.index.get(a)?.length || Infinity) - (this.index.get(b)?.length || Infinity)
                )) {
                const places = this.index.get(w);
                if (!places || places.length > budget) continue;
                budget -= places.length;
                for (const p of places) search(p - limit.heard - 4, p + limit.seeds + 3);
            }
        }
        this.misses++;
        if (this.misses > 4) this.pending = null;
        // Historic evidence alone must not pull a stray word out of an ad-lib.
        if (
            best &&
            heard
                .slice(Math.max(0, best.r - 2 - limit.support), best.r)
                .filter((w) => script.slice(Math.max(0, best.i - 3 - limit.support), best.i).some((t) => similar(w, t.w) > 0))
                .length < limit.support
        )
            return;
        if (!best || best.i === cursor || (best.i < cursor && !best.far)) return;
        if (best.far) {
            const prev = this.pending;
            this.pending = best.i;
            this.misses = 1;
            if (runner && best.rank - runner.rank < 1) return;
            // On slow devices TinyASR may deliver an entire sentence at once.
            // A unique long alignment can stand on its own. Shorter ones need
            // another update continuing in the same region.
            const strong = best.exact >= limit.strong && best.score >= limit.strongScore;
            if (!strong && (revised && best.exact < limit.many + 1 || prev === null || best.i <= prev || best.i - prev > limit.step)) return;
        }
        this.pending = null;
        this.misses = 0;
        this.confident = best.exact >= limit.some && best.r === heard.length - 1 &&
            (!runner || best.rank - runner.rank >= 1);
        this.cursor = best.i;
        return script[best.i].i;
    }
}
