"use strict";
importScripts("align.js");
importScripts("commands.js");
let commands, paused, layout, armedUntil;
let x, models, session, pcm, tracker, language, epoch;
let committed, unfinished, recent, base, now;
const decoder = new TextDecoder();
function put(bytes) {
    const p = x.tinyasr_alloc(bytes.length);
    new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
    return p;
}
// Every session starts its clock at zero: base is when it started.
function open() {
    if (session) x.tinyasr_session_free(session);
    const lang = new TextEncoder().encode(language + "\0"),
        p = put(lang);
    session = x.tinyasr_session_new(models, p, x.tinyasr_clock(), 1, 1, 0, 0);
    x.tinyasr_dealloc(p, lang.length);
    if (!session) throw Error();
}
function start(index, id) {
    open();
    base = now = 0;
    committed = [];
    unfinished = [];
    recent = [];
    armedUntil = 0;
    epoch = id;
    tracker.reset(index);
}
function feed(samples) {
    new Float32Array(x.memory.buffer, pcm, samples.length).set(samples);
    const p = x.tinyasr_session_push(session, pcm, samples.length);
    const bytes = new Uint8Array(x.memory.buffer);
    let end = p;
    while (bytes[end]) end++;
    return JSON.parse(decoder.decode(bytes.subarray(p, end)));
}
// TinyASR decodes an unfinished sentence from its start again and again. Mandarin ones are often long,
// which makes updates rare on slower devices. Begin afresh after a few seconds, at a gap between words,
// and repeat what was said since the last word so that nothing is lost.
function shorten() {
    const last = unfinished.at(-1);
    if (!tracker.han || !last || now - unfinished[0].start < 5 || now - last.end < 0.45) return;
    committed = committed.concat(unfinished).slice(-40);
    unfinished = [];
    const again = recent.slice(-Math.ceil((now - last.end) * 10));
    open();
    base = now - again.reduce((n, samples) => n + samples.length, 0) / 16000;
    again.forEach(feed);
}
function transcript(words) {
    return words.map(w => (w.join ? "" : " ") + w.text).join("");
}

// Process each finalized utterance before a new partial can obscure it.
// Only an explicit wake phrase can arm the next utterance.
function acceptCommand(words) {
    const text = transcript(words);
    let request = wakeRequest(text, tracker.han);
    if (request === null && armedUntil) request = commandText(text, tracker.han);
    if (request === null) return false;
    committed = [];
    if (!request) {
        armedUntil = now + 5;
        postMessage({ epoch, awaiting: true });
    } else {
        postMessage({ epoch, action: navigate(request, tracker, layout) });
        // The editor starts a fresh session even for ambiguous commands.
        epoch = null;
    }
    return true;
}

function push(samples) {
    recent.push(samples);
    if (recent.length > 15) recent.shift();
    now += samples.length / 16000;
    if (armedUntil && now >= armedUntil) {
        armedUntil = 0;
        postMessage({ epoch, awaiting: false });
    }
    let changed = false;
    const at = (w) => ({ ...w, start: w.start + base, end: w.end + base });
    for (const event of feed(samples)) {
        if (event.type === "partial") unfinished = event.open.concat(event.tail).map(at);
        else if (event.type === "commit") {
            unfinished = [];
            if (commands && event.words.length && acceptCommand(event.words)) {
                if (epoch === null) return;
                continue;
            }
            committed = committed.concat(event.words.map(at)).slice(-40);
        } else continue;
        changed = true;
    }
    const words = committed.concat(unfinished).slice(tracker.han ? -40 : -20);
    shorten();
    if (!changed || !words.length || paused || armedUntil) return;
    // Discard old evidence after a pause.
    let i = words.length - 1;
    while (i && words[i].start - words[i - 1].end < 1.8) i--;
    const text = transcript(words.slice(i));
    // Suppress provisional commands. A slow recognition update or a pause
    // alone must never confirm an uncommitted destination.
    if (commands && wakeRequest(text, tracker.han) !== null) return;
    const previous = tracker.last;
    const index = tracker.match(text, unfinished.length > 0);
    if (index !== undefined || tracker.last !== previous) postMessage({ epoch, index, heard: true,
        confident: tracker.confident, recovering: tracker.misses > 1 || tracker.pending !== null });
}

onmessage = ({ data: m }) => {
    try {
        if (m.wasm) {
            language = m.language;
            x = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), {
                env: { now: () => performance.now() / 1000 }
            }).exports;
            const size = m.parts.reduce((n, a) => n + a.byteLength, 0);
            const p = x.tinyasr_alloc(size),
                v = put(new Uint8Array(m.vad));
            let offset = p;
            for (const part of m.parts) {
                new Uint8Array(x.memory.buffer, offset, part.byteLength).set(new Uint8Array(part));
                offset += part.byteLength;
            }
            models = x.tinyasr_load(p, size, v, m.vad.byteLength, 0, 0);
            x.tinyasr_dealloc(p, size);
            x.tinyasr_dealloc(v, m.vad.byteLength);
            if (!models) throw Error();
            pcm = x.tinyasr_alloc(1600 * 4);
            postMessage({ ready: true });
        } else if (m.samples) {
            if (epoch === m.epoch && session) push(m.samples);
            postMessage({ ack: true, epoch: m.epoch });
        } else {
            if (m.language) language = m.language;
            if (m.words) tracker = new Tracker(m.words, language);
            if (m.layout) layout = m.layout;
            commands = Boolean(m.commands && layout);
            paused = m.paused;
            start(m.index, m.epoch);
        }
    } catch {
        postMessage({ failed: true });
    }
};
