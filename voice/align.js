// English normalization. Each expanded token still points to its original screen word.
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

function similar(a, b) {
    if (a === b) return 2;
    if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return -1.6;
    // One edit, or a common spelling/pronunciation variant.
    if (a.replace(/our/g, "or").replace(/ise/, "ize") === b.replace(/our/g, "or").replace(/ise/, "ize"))
        return 1.3;
    if (a.length > b.length) [a, b] = [b, a];
    let i = 0;
    while (a[i] === b[i]) i++;
    return a.slice(i + Number(a.length === b.length)) === b.slice(i + 1) ? 1 : -1.6;
}

const common = new Set("a an and are as at be by for from i in is it of on or that the this to we will with you".split(" "));

// Allow up to two unfinished words at the end of a partial. Track exact hits
// separately so a run of approximate spellings cannot authorize a jump.
class Tracker {
    constructor(words) {
        this.script = [];
        this.index = new Map();
        this.starts = [];
        const normalized = new Map();
        words.forEach((word, i) => {
            this.starts.push(this.script.length);
            if (!normalized.has(word)) normalized.set(word, tokens(word));
            for (const w of normalized.get(word)) {
                if (!this.index.has(w)) this.index.set(w, []);
                this.index.get(w).push(this.script.length);
                this.script.push({ w, i });
            }
        });
        this.reset(0);
    }
    reset(i) {
        this.cursor = this.starts[i] || 0;
        this.last = "";
        this.pending = null;
        this.misses = 0;
    }
    match(text) {
        const heard = tokens(text).slice(-16),
            key = heard.join(" ");
        if (!key || key === this.last) return;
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
                    if (r >= heard.length - 3 && sim > 0 && score === diagonal + sim) {
                        const distance = i - cursor,
                            far = distance > 12 || distance < -2;
                        const lag = heard.length - 1 - r;
                        const rank =
                            score - 2 * lag - Math.min(4, Math.abs(distance) * 0.12) - (distance < 0 ? 1 : 0);
                        // Two short function words are too easy to overhear.
                        // Require an extra anchor outside the immediate phrase.
                        const weak = common.has(heard[r]) && common.has(heard[r - 1]);
                        const required = far ? 4 : weak || distance > 6 ? 3 : 2;
                        if (exact >= required && score >= (far ? 8 : 4)) {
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
        search(cursor - 32, cursor + 30);
        if ((!best || best.far || this.misses > 1) && heard.length >= 4) {
            // Bounded recovery, seeded by rare words even in very long scripts.
            let budget = 48;
            for (const w of heard
                .slice(-6)
                .sort(
                    (a, b) => (this.index.get(a)?.length || Infinity) - (this.index.get(b)?.length || Infinity)
                )) {
                const places = this.index.get(w);
                if (!places || places.length > budget) continue;
                budget -= places.length;
                for (const p of places) search(p - 20, p + 9);
            }
        }
        this.misses++;
        if (this.misses > 4) this.pending = null;
        // Historic evidence alone must not pull a stray word out of an ad-lib.
        if (
            best &&
            !heard
                .slice(Math.max(0, best.r - 3), best.r)
                .some((w) => script.slice(Math.max(0, best.i - 4), best.i).some((t) => similar(w, t.w) > 0))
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
            const strong = best.exact >= 7 && best.score >= 13;
            if (!strong && (prev === null || best.i <= prev || best.i - prev > 5)) return;
        }
        this.pending = null;
        this.misses = 0;
        this.cursor = best.i;
        return script[best.i].i;
    }
}
