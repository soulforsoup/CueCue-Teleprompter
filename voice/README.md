# Offline English and Mandarin voice following

CueCue vendors [TinyASR at c2e03f2](https://github.com/dkaraush/tinyasr/tree/c2e03f26442ab2e4b9e14c3919a85eede2f86d84) under [Apache 2.0](LICENSE-TinyASR), including its English/Russian/Ukrainian and Chinese models. [Silero VAD](https://github.com/snakers4/silero-vad) is [MIT licensed](LICENSE-Silero). The speech model and VAD are decompressed. The numbered `en-` and `zh-` files are consecutive pieces of the original models. No model weights or WASM code were changed. Upstream documents training primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet, CC BY 3.0).

The command grammar and matching changes are original CueCue code under GPL-3.0-or-later. No additional models, external APIs or runtime libraries are used. Both upstream license files are verified and cached with the speech package.

## Rebuilding

The files are ready to serve as committed. To reproduce them from a local checkout of the pinned revision, run the following from the CueCue root.

```sh
node voice/prepare.cjs /path/to/tinyasr
```

This verifies the checkout, extracts the models, splits at 20 MiB, and checks expected SHA-256 values. Run `node voice/prepare.cjs` after editing the worklet, worker, commands or alignment code to update the integrity manifest. Keep `_headers` when serving with Cloudflare Workers Static Assets. Only the worker needs WASM compilation. It does not need a network connection or cross-origin isolation.

## Data flow and limits

- The editor loads only the settings and consent code by default. Installation verifies the length and SHA-256 of every response before putting it in Cache Storage. Cancelling keeps fully verified files for a retry. Each session checks the cache again, without silently fetching missing models.
- One editor captures native-rate audio, resamples to 16 kHz mono, and transfers 100 ms blocks with at most 12 outstanding. Overload drops audio instead of growing an unlimited backlog. One dedicated worker holds the model. Pauses and manual jumps invalidate previous audio and start a fresh decoder session with the same weights. The worker is terminated on exit.
- A local feature check selects one single-threaded runtime, Relaxed SIMD if supported or standard SIMD otherwise. The runtime uses the upstream streaming session API, greedy search and low-CPU refresh. Multi-threaded builds require shared memory and stricter isolation that would affect embedded media. There is no second recording or offline replay. TinyASR may switch to less frequent updates on a busy CPU.
- Only committed words are appended. Revised partials replace the provisional suffix. The matcher aligns up to 16 English tokens or 28 Mandarin tokens near the cursor. After misses the window expands up to threefold. Unique English triples or Mandarin sequences of six characters seed recovery alongside the bounded rare-word search. A confirmed run of five English words or eight Mandarin tokens can relocate directly if its suffix is unique and it contains enough nonfunction words. Long or backward jumps require confirmation or a strong unique phrase. Mandarin is matched character by character with its own thresholds, and numbers are compared as they are read aloud. Scripts in Traditional characters select the model’s Traditional output.
- When commands are enabled, the worker looks for the wake phrase before matching. Only finalized speech can trigger local navigation. A wake phrase spoken alone opens a five-second window for the next instruction. The worker sends a destination or action and discards stale audio. While paused, only command handling runs on recognized text. With commands off the microphone track is disabled on pause.
- Displays map the resulting word index to their own rich-text ranges. The editor receives script words from the primary display and sends only positions to the outputs. No speech is sent to either display. `js/voice.motion.js` turns the uneven updates into a continuous scroll at the measured reading pace. In silence it coasts for less than a line and stops.
- TinyASR decodes an unfinished sentence again from its start at each refresh. Mandarin sentences are often long, so the worker starts a new session at a gap between words after 5 seconds, and repeats the audio since the last word.
- Additional languages need a compatible model, session language code, locale-specific tokenizer and tests.
- The tests use the synthetic eSpeak NG English fixture in `tests/fixtures/voice.wav` (US voice, 145 words per minute, 16 kHz mono, three seconds of lead-in and four of trailing silence). `tests/fixtures/mandarin.wav` was made with Kokoro 82M (Apache 2.0). Run `node tests/alignment.cjs` for alignment and `npx playwright test tests/voice.spec.js tests/microphone.spec.js tests/mandarin.spec.js --workers=1` for browser inference. Chromium also exercises its simulated microphone offline. Compare runtimes with `node tests/voice-benchmark.cjs` and `node tests/voice-benchmark.cjs --relaxed`. Test timing depends on CPU contention.
