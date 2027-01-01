// Validate one i8x16.relaxed_swizzle instruction without fetching or
// executing either runtime. Both builds are single-threaded.
const voiceLanguages = { en: "English", zh: "Mandarin" };
function voiceFiles(language) {
    const relaxed = window.WebAssembly && WebAssembly.validate(Uint8Array.of(
        0,97,115,109,1,0,0,0, 1,6,1,96,1,123,1,123, 3,2,1,0,
        10,11,1,9,0,32,0,32,0,253,128,2,11
    ));
    // The runtime, the voice detector, the model in pieces, support scripts and license texts.
    return [voiceInventory[relaxed ? 0 : 1], ...voiceInventory.slice(2)].filter(
        ([name]) => !/^[a-z]{2}-\d/.test(name) || name.startsWith(language + "-")
    );
}

// The Mandarin model writes either kind of characters. It should be the kind the script uses.
function voiceCode(language, words) {
    if (language !== "zh") return language;
    const count = (kind) => words.join("").match(kind)?.length || 0;
    return count(/[們個來時這國說為會學對開關發經過還後裡點麼與車東長門問間無業產頭]/g) >
        count(/[们个来时这国说为会学对开关发经过还后里点么与车东长门问间无业产头]/g)
        ? "zh-Hant"
        : "zh-Hans";
}

// Only the editor owns audio. Displays exchange script positions, never microphone data.
function voiceControl(broadcast) {
    const el = (id) => document.getElementById(id);
    const toggle = el("followVoice"),
        dialog = el("voiceDialog"),
        button = el("voiceDownload");
    const status = el("voiceStatus"),
        progress = el("voiceProgress"),
        note = el("voiceNote"),
        choice = el("voiceLanguage");
    const commands = el("voiceCommands");
    let voiceAssets, total;
    let prompting = false, // Between the start and the end of the prompter.
        afterDialog = null; // What to do once the download is over: called with whether it's installed.
    const cacheName = "cuecue-voice-en",
        key = "IFTeleprompterVoice",
        languageKey = "IFTeleprompterVoiceLanguage";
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
    commands.disabled = !supported;
    commands.checked = supported && dataManager.getItem("CueCueCommands") === "on";
    commands.onchange = () => {
        try { localStorage.setItem("CueCueCommands", commands.checked ? "on" : "off"); } catch {}
        if (live) sync(live);
    };
    toggle.disabled = !supported;
    if (!supported) el("voiceUnsupported").hidden = false;
    set(Boolean(supported && dataManager.getItem(key) === "on"), false);
    function setLanguage(language) {
        choice.value = voiceLanguages[language] ? language : "en";
        voiceAssets = voiceFiles(choice.value);
        total = voiceAssets.reduce((n, [, length]) => n + length, 0);
        el("voiceSize").textContent = (total / 1e6).toFixed(1) + " MB";
        el("voiceName").textContent = voiceLanguages[choice.value];
    }
    setLanguage(dataManager.getItem(languageKey));
    choice.disabled = !supported;
    function keepLanguage() {
        try {
            localStorage.setItem(languageKey, choice.value);
        } catch {}
    }
    choice.onchange = () => {
        setLanguage(choice.value);
        keepLanguage();
        // The other language may need its own download.
        if (toggle.checked) {
            set(false);
            toggle.checked = true;
            toggle.onchange();
        }
    };

    // The switches over the script. They only show what's happening: see start and stop.
    function showMode() {
        const on = Boolean(live);
        el("useSpeed").setAttribute("aria-pressed", !on);
        el("useVoice").setAttribute("aria-pressed", on);
        el("useVoice").disabled = !supported;
        el("spokenLanguage").hidden = !on;
        el("slower").hidden = el("faster").hidden = el("prompterTime").hidden = on;
        for (const option of el("spokenLanguage").children) {
            option.setAttribute("aria-pressed", on && option.dataset.language === live.language);
            // The same microphone is used for the other language, once it's allowed.
            option.disabled = !live?.stream;
        }
    }

    // A quick look, without reading them. They're verified when they are used.
    async function installed() {
        const files = voiceAssets;
        const cache = await caches.open(cacheName);
        const found = await Promise.all(files.map(([name]) => cache.match(url(name))));
        return found.every(Boolean);
    }
    function askToInstall(after) {
        afterDialog = after;
        button.textContent = "Download & Enable";
        note.textContent = "";
        progress.hidden = true;
        if (!dialog.open) dialog.showModal();
    }

    // Read and hash cached bytes as well. Only an explicit install may use the network.
    async function assets(signal) {
        const files = voiceAssets; // Before waiting: the choice may change.
        const cache = await caches.open(cacheName),
            buffers = [];
        let complete = 0;
        for (const [name, size, hash] of files) {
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
        return buffers.filter((_, i) => /^(?:tinyasr.*\.wasm|vad\.bin|[a-z]{2}-\d+)$/.test(files[i][0]));
    }
    function show(n) {
        progress.value = n / total;
        note.textContent = (n / 1e6).toFixed(1) + " of " + (total / 1e6).toFixed(1) + " MB verified or received";
    }
    toggle.onchange = async () => {
        if (!toggle.checked) return set(false);
        toggle.checked = false;
        toggle.disabled = choice.disabled = true;
        try {
            await assets();
            set(true);
        } catch {
            askToInstall(null);
        } finally {
            toggle.disabled = choice.disabled = false;
        }
    };
    function cancel(done) {
        download?.abort();
        download = null;
        button.disabled = false;
        dialog.close();
        const after = afterDialog;
        afterDialog = null;
        after?.(done === true);
    }
    dialog.oncancel = el("voiceCancel").onclick = () => cancel();
    button.onclick = async () => {
        const controller = (download = new AbortController());
        button.disabled = true;
        progress.hidden = false;
        show(0);
        try {
            await assets(controller.signal);
            if (download !== controller) return;
            set(true);
            cancel(true);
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
        showMode();
        if (!s) return;
        toggle.disabled = choice.disabled = false;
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
        const mode = live?.ready ? (commands.checked ? "Commands on" : "Commands off") + " · " : "";
        const next = text + " · " + mode + "Use speed";
        if (status.textContent !== next) status.textContent = next;
    }
    function showListening(s) {
        label(s.playing ? "Listening" : commands.checked ? "Voice paused · Mic on" : "Voice paused");
    }
    function sync(s) {
        if (!s.ready || !s.words) return;
        // Reject delayed recognition from before a pause, restart or seek.
        s.epoch++;
        clearTimeout(s.lost);
        s.lost = null;
        const listening = s.playing || commands.checked;
        s.stream.getAudioTracks()[0].enabled = listening;
        showListening(s);
        const words = s.sent ? undefined : s.words;
        s.worker.postMessage({ words, layout: words && s.layout, commands: commands.checked,
            paused: !s.playing, language: words && voiceCode(s.language, words), index: s.index, epoch: s.epoch });
        s.sent = true;
        // Each acknowledged 100 ms chunk grants one more capture slot.
        s.capture.port.postMessage({ reset: true, credit: listening ? 12 : 0, epoch: s.epoch });
    }
    // "from" is the session in the other language, whose microphone and place in the script go on.
    async function start(from) {
        if (!toggle.checked) return;
        toggle.disabled = choice.disabled = true;
        const s = (live = { epoch: 0, playing: from?.playing ?? true, index: from?.index ?? 0, language: choice.value, words: from?.words, layout: from?.layout });
        showMode();
        status.hidden = false;
        label("Starting microphone");
        const fail = () => {
            if (live === s) fallback("Voice unavailable");
        };
        try {
            s.context = new AudioContext();
            const resumed = s.context.resume();
            resumed.catch(fail);
            const stream = from?.stream || await navigator.mediaDevices.getUserMedia({
                audio: {
                    channelCount: 1,
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
            if (live !== s) return stream.getTracks().forEach((t) => t.stop());
            s.stream = stream;
            showMode();
            stream.getAudioTracks()[0].onended = fail;
            label("Loading " + voiceLanguages[s.language]);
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
                    // Switched on while prompting: it scrolled at its speed until now.
                    if (!s.words) broadcast({ voiceOn: true });
                    sync(s);
                }
                if (data.epoch !== s.epoch) return;
                if (data.ack) return s.capture.port.postMessage({ epoch: s.epoch });
                if (data.awaiting !== undefined && commands.checked) {
                    clearTimeout(s.lost);
                    s.lost = null;
                    if (data.awaiting) label(s.playing ? "Say a command" : "Paused · Mic on · Say a command");
                    else showListening(s);
                    return;
                }
                if (data.action && commands.checked) {
                    const { index, playing, error } = data.action;
                    if (index !== undefined) {
                        s.index = index;
                        broadcast({ voiceJump: index });
                    }
                    if (playing !== undefined && playing !== s.playing) {
                        s.playing = playing;
                        broadcast({ voicePlay: playing });
                    }
                    sync(s);
                    if (error) label(error + (s.playing ? "" : " · Paused · Mic on"));
                    return;
                }
                if (!s.playing) return;
                if (data.index !== undefined) {
                    clearTimeout(s.lost);
                    s.lost = null;
                    label("Listening · Locked");
                    s.index = data.index;
                    broadcast({ voiceWord: s.index, confident: data.confident });
                } else if (data.heard) {
                    label(data.recovering ? "Listening · Recovering" : "Listening · Uncertain");
                    if (!s.lost) s.lost = setTimeout(() => label("Read a few script words"), 2600);
                }
            };
            s.worker.postMessage({ wasm, vad, parts, language: s.language }, [wasm, vad, ...parts]);
        } catch (err) {
            if (s === live && err.message === "missing" && prompting && dialog.open === false && s.asked) {
                fallback();
                askToInstall((done) => done && prompting && start());
            } else if (s === live)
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
            s.layout = message.voiceLayout;
            s.sent = false;
        }
        if (message.voiceIndex !== undefined) s.index = message.voiceIndex;
        const playing = message.status?.playing;
        if (playing !== undefined && playing !== s.playing) s.playing = playing;
        else if (message.voiceIndex === undefined) return;
        sync(s);
    }
    async function useVoice() {
        if (live || !supported) return;
        if (!(await installed())) return askToInstall((done) => done && prompting && !live && start());
        if (live || !prompting) return;
        set(true);
        start();
        live.asked = true;
    }
    function useSpeed() {
        if (live) fallback();
    }
    async function speak(language) {
        const s = live;
        if (!s?.stream || s.language === language) return;
        const change = () => {
            keepLanguage();
            if (live !== s) return;
            const stream = s.stream;
            stream.getAudioTracks()[0].onended = null;
            s.stream = null;
            stop();
            start({ stream, words: s.words, layout: s.layout, index: s.index, playing: s.playing });
            live.asked = true;
        };
        setLanguage(language);
        if (await installed()) change();
        // Meanwhile it keeps following in the language it has.
        else askToInstall((done) => (done ? change() : setLanguage(s.language)));
    }
    return {
        start() {
            prompting = true;
            start();
            showMode();
        },
        stop() {
            prompting = false;
            stop();
        },
        update, useSpeed, useVoice, speak
    };
}
