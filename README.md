# CueCue

A free teleprompter that runs in your browser. There's nothing to install and no account, and your scripts never leave your device.

**[Open CueCue](https://cuecue.224888.xyz/)**

[![Tests](https://github.com/soulforsoup/CueCue-Teleprompter/actions/workflows/tests.yml/badge.svg)](https://github.com/soulforsoup/CueCue-Teleprompter/actions/workflows/tests.yml)

![The CueCue editor, with a script on the left and the settings on the right](img/screenshot.png)

## Features

- **Write or import.** A full text editor that also imports Word documents (`.docx`), text and HTML files.
- **Readable at a distance.** Set the text size and width, the colours, and the spacing between lines and after line breaks separately.
- **Control it while you read.** Change the speed, pause, or drag the script, with the keyboard, mouse or touch. See the time left, and use the progress bar to go to any part.
- **Works with teleprompter glass.** Mirror or flip the script, and prompt on a second screen while you edit on the first.
- **Markers.** Jump to any part of the script with a key.
- **Works offline.** After the first visit it doesn't need the internet, and it can be installed as an app.
- **Light and dark.** Follows your device, or your choice.

## Follow my voice

Under **Scrolling**, turn on **Follow my voice** and choose **Download & Enable**. Pick **English** or **Mandarin** under **Spoken language**. The English engine needs about 41.4 MB once, and the Mandarin one 53.0 MB. Use HTTPS or localhost in a browser with WebAssembly SIMD, AudioWorklet and Cache Storage. The browser may evict the files along with other site data.

Start prompting and allow the microphone. Wait for **Listening** before reading. The script scrolls at your pace and eases to a stop when you do. Ad-libs, questions from the audience and other unscripted words don’t move it. Skip ahead or go back, and it finds you again after a few consecutive script words. If it loses your place, read a few distinctive words or drag to the right line. Pause with Space or a tap. While prompting, the controls switch between **Speed** and **Voice** at any time, and between **EN** and **中文** while the voice is on. Voice mode uses the middle when shading is off.

Speech recognition runs on the presenting device. CueCue keeps a short working buffer in memory, never saves the recording or transcript, and stops the microphone when you leave prompting. It cannot identify individual speakers, so anyone who reads the script aloud near the microphone moves it. One language works at a time. Use a close microphone and rehearse in the actual room, especially on slower devices.

### Hands-free navigation

Under **Scrolling**, enable **Voice commands** as well as **Follow my voice**. Commands are off by default. When enabled, **the microphone stays on during pauses** so you can resume hands-free. Exit prompting or switch to Speed to stop capture. Anyone near the mic can issue a command. Leave the option off when reading a script that contains the wake phrase.

Check that the prompt shows **Commands on**. Say “Hey computer” in English (“Hey CueCue” also works when recognized), or “嘿 QQ” in Mandarin. Give the instruction in the same breath, or wait for **Say a command** and follow up within five seconds. Pause briefly after the instruction so the recognizer can finalize it. For example, “Hey computer, I wanna go to the start.”

| After “Hey computer” | After “嘿 QQ” | Result |
|---|---|---|
| Go to the start / Let's start over | 回到开头 | First word |
| Go to the middle / Halfway | 跳到中间 | Midpoint by spoken tokens |
| Go to the end / Go to the bottom | 跳到结尾 | Last spoken word |
| Go back two paragraphs | 上两段 | Two paragraphs back |
| Take that again | 再来一次 | Current paragraph |
| Skip this section | 下一节 | Next heading |
| Go to marker three | 跳到标记三 | Third marked passage in reading order |
| Go to the conclusion | 跳到结论 | Heading, marker text or unique wording |
| Start from the biggest challenge | 从最大的挑战开始 | Find those words |
| Pause / Continue | 暂停 / 继续 | Pause or resume |

English also accepts “Take me to the middle of the script”, “Go to 75 percent”, “Go to paragraph three”, “Next marker”, “Previous section”, “Last paragraph”, “Skip forward two paragraphs”, “Find the biggest challenge”, “Stop scrolling” and “Carry on”. Positions count from one. “Go to the end” centers the last word, while “Last paragraph” takes you to the start of the closing paragraph. A jump keeps your current play or pause state.

During normal reading, speed ramps up and down around the focus line. Longer jumps fade between positions. The system’s reduced motion preference turns off the fade and continuous scroll.

Use the editor’s heading styles to name sections. If a phrase occurs more than once, try a longer phrase. A jump during a pause leaves the script paused. Commands use local phrase rules and can be misheard. They do not interpret arbitrary paraphrases.

While reading, **Locked** means the matcher found your place. **Uncertain** and **Recovering** mean it needs more evidence. Read a distinctive phrase anywhere in the script to help it find you again. No wake phrase is needed for normal reading.

The first install or an update needs the site files, which can also be served on localhost. After updating, use **Download & Enable** again if prompted. Already verified model pieces are reused. Voice features work offline after installation.

## Your scripts

Scripts save as you type, in your browser's storage on your device. Nothing is uploaded. Clearing the browser's data deletes them, and Safari may do so if you don't use the site for 7 days, so download a copy of the ones you want to keep. CueCue shows which ones you haven't downloaded. Earlier versions of each script are kept in the browser too, under the clock button.

## Keyboard shortcuts

These work while prompting.

| Key | Action |
|---|---|
| Space | Pause or resume |
| Up and Down, or W and S | Change the speed |
| Left and Right, or A and D | Change the text size |
| Page Up and Page Down | Move half a screen |
| Home and End | Previous and next marker |
| Backspace | Restart the timer |
| F11 | Fullscreen |
| Esc | Back to the editor |

F8 starts and stops prompting, and Ctrl+S or Cmd+S saves.

## Hosting it yourself

It's a static website without a build step, so any web server can host this folder as it is. To try it on your computer:

```bash
python3 -m http.server
```

Then open http://localhost:8000.

`sw.js` keeps a copy of the site in the browser for offline use. It tries the network first for the app. The optional [speech engine](voice/README.md) has a separate, consent-only cache. Keep its assets out of the app's precache list.

## Tests

The browser tests cover Chromium, Firefox and WebKit (the engine of Safari). To run them on your computer, with [Node.js](https://nodejs.org/) and Python 3:

```bash
npm install
```

```bash
npx playwright install
```

```bash
node tests/alignment.cjs
npm test
```

## Libraries

These are included in this repository, minified and unmodified. Their full source code is at the links.

| Library | Used for | License | Source code |
|---|---|---|---|
| [TinyMCE](https://www.tiny.cloud/) 8.12.0 | Text editor | GPL 2 or later | [tinymce/tinymce](https://github.com/tinymce/tinymce/tree/8.12.0) |
| [KaTeX](https://katex.org/) 0.19.4 | Equations | MIT | [KaTeX/KaTeX](https://github.com/KaTeX/KaTeX/tree/v0.19.4) |
| [Mammoth](https://github.com/mwilliamson/mammoth.js) 1.13.1 | Word documents | BSD 2-Clause | [mwilliamson/mammoth.js](https://github.com/mwilliamson/mammoth.js/tree/1.13.1) |

The offline voice package includes [TinyASR](https://github.com/dkaraush/tinyasr) ([Apache 2.0](voice/LICENSE-TinyASR)) and [Silero VAD](https://github.com/snakers4/silero-vad) ([MIT](voice/LICENSE-Silero)). See [speech engine credits and revision](voice/README.md).

## Credits and license

CueCue is a modified version of [Imaginary Teleprompter](https://github.com/ImaginarySense/Imaginary-Teleprompter) 2.4.0, modified since 28 December 2026. The [changelog](CHANGELOG.txt) lists what's different. It isn't made or endorsed by Imaginary Sense.

Copyright (C) 2015 Imaginary Sense Inc. and contributors.

- Authors of the original:
  - Javier Cordero <javier@imaginary.tech>
  - Victor Ortiz <va2ron1@imaginary.tech>
- Contributors:
  - Keyvan Pérez <keyvan.perez2@gmail.com>
  - Rafael Sierra <rafael.sierra2@upr.edu>

This software, including the modifications, is under the [GNU General Public License, version 3](LICENSE) or later, without any warranty. The images are under [CC BY 4.0](img/LICENSE).
