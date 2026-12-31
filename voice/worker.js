"use strict";
importScripts("align.js");
let x, models, session, pcm, tracker, language, committed, epoch;
const decoder = new TextDecoder();
function put(bytes) {
    const p = x.tinyasr_alloc(bytes.length);
    new Uint8Array(x.memory.buffer, p, bytes.length).set(bytes);
    return p;
}
function start(index, id) {
    if (session) x.tinyasr_session_free(session);
    const lang = new TextEncoder().encode(language + "\0"),
        p = put(lang);
    session = x.tinyasr_session_new(models, p, x.tinyasr_clock(), 1, 1, 0, 0);
    x.tinyasr_dealloc(p, lang.length);
    if (!session) throw Error();
    committed = [];
    epoch = id;
    tracker.reset(index);
}
function push(samples) {
    new Float32Array(x.memory.buffer, pcm, samples.length).set(samples);
    const p = x.tinyasr_session_push(session, pcm, samples.length);
    const bytes = new Uint8Array(x.memory.buffer);
    let end = p;
    while (bytes[end]) end++;
    let current;
    for (const event of JSON.parse(decoder.decode(bytes.subarray(p, end)))) {
        if (event.type === "partial") current = committed.concat(event.open, event.tail);
        if (event.type === "commit" || event.type === "replace") {
            committed = (event.type === "commit" ? committed.concat(event.words) : event.words).slice(-20);
            current = committed;
        }
    }
    if (!current?.length) return;
    const words = current.slice(-20);
    // Discard old evidence after a pause.
    let i = words.length - 1;
    while (i && words[i].start - words[i - 1].end < 1.8) i--;
    const previous = tracker.last;
    const index = tracker.match(
        words
            .slice(i)
            .map((w) => w.text)
            .join(" ")
    );
    if (tracker.last !== previous) postMessage({ epoch, index, heard: true });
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
            if (m.words) tracker = new Tracker(m.words);
            start(m.index, m.epoch);
        }
    } catch {
        postMessage({ failed: true });
    }
};
