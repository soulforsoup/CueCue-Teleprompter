// Exercise the shipped worker against synthetic mono 16 kHz signed PCM.
// Run on an idle machine. This measures inference, excluding audio capture,
// screen rendering, file I/O and network time.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const script =
    "Good morning everyone Thank you for joining us today We are here to share our plans for the future Our company continues to grow across the world";
const root = path.join(__dirname, "../voice");
const read = (name) => fs.readFileSync(path.join(root, name));
const buffer = (name) => Uint8Array.from(read(name)).buffer;
const pcm = Float32Array.from(
    new Int16Array(buffer("../tests/fixtures/voice.wav"), 44),
    (sample) => sample / 32768
);
const updates = [];
let end = 0;
const context = vm.createContext({
    TextEncoder,
    TextDecoder,
    performance,
    importScripts(name) {
        vm.runInContext(read(name).toString(), context, { filename: name });
    },
    postMessage(message) {
        if (message.failed) throw Error("Inference failed");
        if (message.index !== undefined) updates.push([end / 16000, message.index]);
    }
});
context.importScripts("worker.js");
const send = (data) => context.onmessage({ data });
const assets = {
    language: "en",
    wasm: buffer(process.argv.includes("--relaxed") ? "tinyasr-relaxed.wasm" : "tinyasr.wasm"),
    vad: buffer("vad.bin"),
    parts: [buffer("en-00"), buffer("en-01")]
};
const start = performance.now();
send(assets);
send({ words: script.split(" "), index: 0, epoch: 1 });
const init = performance.now() - start;
const before = process.cpuUsage();
const times = [];
for (let i = 0; i < pcm.length; i += 1600) {
    end = Math.min(i + 1600, pcm.length);
    const now = performance.now();
    send({ samples: pcm.subarray(i, end), epoch: 1 });
    times.push(performance.now() - now);
}
const cpu = process.cpuUsage(before);
times.sort((a, b) => a - b);
console.table({
    audioSeconds: pcm.length / 16000,
    initMs: Math.round(init),
    wallMs: Math.round(performance.now() - start - init),
    cpuMs: Math.round((cpu.user + cpu.system) / 1000),
    p95PushMs: Math.round(times[Math.floor(times.length * 0.95)]),
    maxPushMs: Math.round(times.at(-1)),
    wasmMiB: vm.runInContext("x.memory.buffer.byteLength", context) / 1048576,
    firstMatchSecondsAfterLeadIn: updates[0]?.[0] - 3,
    acceptedPositions: updates.length,
    lastWord: (updates.at(-1)?.[1] ?? -1) + 1,
    totalWords: script.split(" ").length
});
