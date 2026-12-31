// Validate one i8x16.relaxed_swizzle instruction without fetching or
// executing either runtime. Both builds are single-threaded.
function voiceFiles() {
    const relaxed = window.WebAssembly && WebAssembly.validate(Uint8Array.of(
        0,97,115,109,1,0,0,0, 1,6,1,96,1,123,1,123, 3,2,1,0,
        10,11,1,9,0,32,0,32,0,253,128,2,11
    ));
    return [voiceInventory[relaxed ? 0 : 1], ...voiceInventory.slice(2)];
}

// Only the editor owns audio. Displays exchange script positions, never microphone data.
function voiceControl(broadcast) {
    const el = (id) => document.getElementById(id);
    const toggle = el("followVoice"),
        dialog = el("voiceDialog"),
        button = el("voiceDownload");
    const status = el("voiceStatus"),
        progress = el("voiceProgress"),
        note = el("voiceNote");
    const voiceAssets = voiceFiles();
    const total = voiceAssets.reduce((n, [, length]) => n + length, 0);
    const cacheName = "cuecue-voice-en",
        key = "IFTeleprompterVoice";
    const supported =
        window.isSecureContext &&
        window.caches &&
        window.AudioWorkletNode &&
        navigator.mediaDevices?.getUserMedia &&
        window.WebAssembly &&
        window.AudioContext;
    let download, live;
    const url = (name) => "voice/" + name;
    function set(enabled, persist = true) {
        toggle.checked = enabled;
        el("speed").disabled = el("acceleration").disabled = enabled;
        if (persist)
            try {
                localStorage.setItem(key, enabled ? "on" : "off");
            } catch {}
    }
    toggle.disabled = !supported;
    if (!supported) el("voiceUnsupported").hidden = false;
    set(Boolean(supported && dataManager.getItem(key) === "on"), false);
    el("voiceSize").textContent = (total / 1e6).toFixed(1) + " MB";

    // Read and hash cached bytes as well. Only an explicit install may use the network.
    async function assets(signal) {
        const cache = await caches.open(cacheName),
            buffers = [];
        let complete = 0;
        for (const [name, size, hash] of voiceAssets) {
            const path = url(name);
            async function valid(bytes) {
                if (bytes?.byteLength !== size) return false;
                const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
                return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") === hash;
            }
            let bytes = await (await cache.match(path))?.arrayBuffer();
            if (!(await valid(bytes))) {
                if (!signal) throw Error("missing");
                const response = await fetch(path, {
                    signal,
                    cache: "no-store",
                    redirect: "error",
                    mode: "same-origin"
                });
                if (!response.ok) throw Error();
                const reader = response.body.getReader(),
                    data = new Uint8Array(size);
                let offset = 0;
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    data.set(value, offset);
                    offset += value.length;
                    show(complete + offset);
                }
                bytes = data.buffer;
                if (offset !== size || !(await valid(bytes))) throw Error();
                signal.throwIfAborted();
                const headers = new Headers(response.headers);
                headers.delete("content-encoding");
                headers.delete("content-length");
                await cache.put(path, new Response(bytes, { headers }));
            }
            complete += size;
            if (signal) {
                signal.throwIfAborted();
                show(complete);
            }
            buffers.push(bytes);
        }
        return buffers.slice(0, 4);
    }
    function show(n) {
        progress.value = n / total;
        note.textContent = (n / 1e6).toFixed(1) + " of " + (total / 1e6).toFixed(1) + " MB verified or received";
    }
    toggle.onchange = async () => {
        if (!toggle.checked) return set(false);
        toggle.checked = false;
        toggle.disabled = true;
        try {
            await assets();
            set(true);
        } catch {
            button.textContent = "Download & Enable";
            note.textContent = "";
            progress.hidden = true;
            dialog.showModal();
        } finally {
            toggle.disabled = false;
        }
    };
    function cancel() {
        download?.abort();
        download = null;
        button.disabled = false;
        dialog.close();
    }
    dialog.oncancel = el("voiceCancel").onclick = cancel;
    button.onclick = async () => {
        const controller = (download = new AbortController());
        button.disabled = true;
        progress.hidden = false;
        show(0);
        try {
            await assets(controller.signal);
            if (download !== controller) return;
            set(true);
            cancel();
        } catch {
            if (download !== controller) return;
            controller.abort();
            note.textContent = "Couldn’t install voice following. Check your connection and free storage.";
            button.disabled = false;
            button.textContent = "Retry";
        }
    };

    function stop() {
        const s = live;
        live = null;
        status.hidden = true;
        el("slower").disabled = el("faster").disabled = false;
        el("prompterTime").hidden = false;
        if (!s) return;
        toggle.disabled = false;
        clearTimeout(s.lost);
        clearTimeout(s.watch);
        s.worker?.terminate();
        s.source?.disconnect();
        s.capture?.port.close();
        s.capture?.disconnect();
        s.stream?.getTracks().forEach((t) => t.stop());
        s.context?.close().catch(() => {});
    }
    function fallback(reason) {
        stop();
        set(false);
        broadcast({ voiceOff: true });
        if (reason) {
            status.hidden = false;
            status.textContent = reason + " · Dismiss";
        }
    }
    status.onclick = () => (live ? fallback() : (status.hidden = true));
    window.addEventListener("pagehide", stop);
    function label(text) {
        const next = text + " · Use speed";
        if (status.textContent !== next) status.textContent = next;
    }
    function sync(s) {
        if (!s.ready || !s.words) return;
        // Reject delayed recognition from before a pause, restart or seek.
        s.epoch++;
        clearTimeout(s.lost);
        s.lost = null;
        s.stream.getAudioTracks()[0].enabled = s.playing;
        label(s.playing ? "Listening" : "Voice paused");
        s.worker.postMessage({ words: s.sent ? undefined : s.words, index: s.index, epoch: s.epoch });
        s.sent = true;
        // Each acknowledged 100 ms chunk grants one more capture slot.
        s.capture.port.postMessage({ reset: true, credit: s.playing ? 12 : 0, epoch: s.epoch });
    }
    async function start() {
        if (!toggle.checked) return;
        toggle.disabled = true;
        const s = (live = { epoch: 0, playing: true, index: 0 });
        status.hidden = false;
        label("Starting microphone");
        el("slower").disabled = el("faster").disabled = el("prompterTime").hidden = true;
        const fail = () => {
            if (live === s) fallback("Voice unavailable");
        };
        try {
            s.context = new AudioContext();
            const resumed = s.context.resume();
            resumed.catch(fail);
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
            if (live !== s) return stream.getTracks().forEach((t) => t.stop());
            s.stream = stream;
            stream.getAudioTracks()[0].onended = fail;
            label("Loading English");
            s.watch = setTimeout(fail, 30000);
            const [wasm, vad, ...parts] = await assets();
            if (live !== s) return;
            await resumed;
            await s.context.audioWorklet.addModule(url("capture.js"));
            if (live !== s) return;
            s.capture = new AudioWorkletNode(s.context, "cue-capture");
            s.source = s.context.createMediaStreamSource(stream);
            s.source.connect(s.capture).connect(s.context.destination);
            s.capture.onprocessorerror = fail;
            s.worker = new Worker(url("worker.js"));
            s.worker.onerror = fail;
            s.worker.onmessageerror = fail;
            s.capture.port.onmessage = ({ data }) => {
                if (s === live && s.epoch === data.epoch) s.worker.postMessage(data, [data.samples.buffer]);
            };
            s.worker.onmessage = ({ data }) => {
                if (live !== s) return;
                if (data.failed) return fail();
                if (data.ready) {
                    clearTimeout(s.watch);
                    s.ready = true;
                    sync(s);
                }
                if (data.epoch !== s.epoch || !s.playing) return;
                if (data.ack) s.capture.port.postMessage({ epoch: s.epoch });
                if (data.index !== undefined) {
                    clearTimeout(s.lost);
                    s.lost = null;
                    label("Listening");
                    s.index = data.index;
                    broadcast({ voiceWord: s.index });
                } else if (data.heard && !s.lost) {
                    s.lost = setTimeout(() => label("Read a few script words"), 2600);
                }
            };
            s.worker.postMessage({ wasm, vad, parts, language: "en" }, [wasm, vad, ...parts]);
        } catch (err) {
            if (s === live)
                fallback(
                    err.name === "NotAllowedError"
                        ? "Allow microphone access to follow voice"
                        : err.message === "missing"
                          ? "Enable voice again to reinstall"
                          : "Voice unavailable"
                );
        }
    }
    function update(message) {
        const s = live;
        if (!s) {
            if (message.voiceWords) broadcast({ voiceOff: true });
            return;
        }
        if (message.voiceWords) {
            s.words = message.voiceWords;
            s.sent = false;
        }
        if (message.voiceIndex !== undefined) s.index = message.voiceIndex;
        const playing = message.status?.playing;
        if (playing !== undefined && playing !== s.playing) s.playing = playing;
        else if (message.voiceIndex === undefined) return;
        sync(s);
    }
    return { start, stop, update };
}
