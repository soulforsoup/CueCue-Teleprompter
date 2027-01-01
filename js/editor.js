/*
	Imaginary Teleprompter
	Copyright (C) 2015 Imaginary Sense Inc. and contributors
	Modified for CueCue since December 2026: see CHANGELOG.txt

	This file is part of Imaginary Teleprompter.

	Imaginary Teleprompter is free software: you can redistribute it and/or modify
	it under the terms of the GNU General Public License as published by
	the Free Software Foundation, either version 3 of the License, or
	(at your option) any later version.

	Imaginary Teleprompter is distributed in the hope that it will be useful,
	but WITHOUT ANY WARRANTY; without even the implied warranty of
	MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
	GNU General Public License for more details.

	You should have received a copy of the GNU General Public License
	along with Imaginary Teleprompter.  If not, see <https://www.gnu.org/licenses/>.
*/

// Main program of the editor page: settings, and starting and controlling prompters.
(function() {
    'use strict';

    var voice, seeking = false, prompterProgress = 0, leavingFullscreen = false;

    // Shared with teleprompter.js.
    var command = Object.freeze({
        "incVelocity": 1,
        "decVelocity": 2,
        "iSync": 3,
        "sync": 4,
        "togglePlay": 5,
        "internalPlay": 6,
        "internalPause": 7,
        "play": 8,
        "pause": 9,
        "stopAll": 10,
        "incFont": 11,
        "decFont": 12,
        "anchor": 13,
        "close": 14,
        "restoreEditor": 15,
        "resetTimer": 16,
        "nextAnchor": 17,
        "previousAnchor": 18,
        "fastForward": 19,
        "rewind": 20,
        "update": 21,
        "restart": 22,
        "seek": 23
    });

    // Any other key jumps to the marker with that name.
    var KEYS = {
        "s": command.incVelocity,
        "arrowdown": command.incVelocity,
        "w": command.decVelocity,
        "arrowup": command.decVelocity,
        "d": command.incFont,
        "arrowright": command.incFont,
        "a": command.decFont,
        "arrowleft": command.decFont,
        " ": command.togglePlay,
        ".": command.sync,
        "backspace": command.resetTimer,
        "home": command.previousAnchor,
        "end": command.nextAnchor,
        "pagedown": command.fastForward,
        "pageup": command.rewind
    };

    var SETTINGS_KEY = "IFTeleprompterSettings",
        SESSION_KEY = "IFTeleprompterSession",
        PANEL_KEY = "IFTeleprompterSettingsPanel",
        SLIDERS = ["fontSize", "promptWidth", "lineSpacing", "breakSpacing", "speed", "acceleration"];

    var prompting = false,
        inFrame = false,            // Whether each prompter is running.
        prompterWindow = null,
        editorFocused = false,
        spacingChosen = false,      // False until line spacing is set in this version.
        styleId = themes.DEFAULT_ID,
        controlsTimer = null,
        waiting = null,             // Commands for a prompter that's still loading.
        abandoned = false;          // True after a factory reset: nothing may be saved.

    function $id(id) {
        return document.getElementById(id);
    }

    /* Settings */

    function showSettings() {
        SLIDERS.forEach(function(id) {
            var input = $id(id);
            document.querySelector('output[for="' + id + '"]').textContent =
                Number(input.value).toFixed(input.dataset.decimals || 0) + (input.dataset.unit || "");
            input.style.setProperty("--fill", (input.value - input.min) / (input.max - input.min) * 100 + "%");
        });
        var style = $id("prompt").style;
        style.setProperty("--text-size", $id("fontSize").value / 100);
        style.setProperty("--text-width", $id("promptWidth").value);
        style.setProperty("--line-spacing", $id("lineSpacing").value);
        style.setProperty("--break-spacing", $id("breakSpacing").value);
        themes.apply(styleId, $id("promptcontainer"));
        $id("editStyle").disabled = !themes.isCustom(styleId);
    }

    // May throw if the browser's storage is full.
    function saveSettings() {
        var data = {
            primary: Number($id("primary").value),
            secondary: Number($id("secondary").value),
            prompterStyle: styleId,
            focusMode: Number($id("focus").value),
            timer: $id("timer").checked,
            spacingChosen: spacingChosen
        };
        SLIDERS.forEach(function(id) {
            data[id] = Number($id(id).value);
        });
        dataManager.setItem(SETTINGS_KEY, JSON.stringify({ data: data }));
    }

    function rememberSettings() {
        if (abandoned)
            return;
        try {
            saveSettings();
        } catch (err) {
            console.error(err);
        }
    }

    function loadSettings() {
        var settings = dataManager.getJSON(SETTINGS_KEY),
            data = settings && settings.data || {};

        function select(id, value) {
            var input = $id(id);
            if (Array.from(input.options).some(function(option) { return option.value === String(value); }))
                input.value = value;
        }
        listStyles(themes.get(data.prompterStyle).id);
        select("primary", data.primary);
        select("secondary", data.secondary);
        select("focus", data.focusMode);
        $id("timer").checked = !!data.timer;
        // Sizes are relative to the width, which on a phone held upright is little.
        if (!settings && appearance.isPhone() && window.innerWidth < window.innerHeight)
            $id("fontSize").value = 170;
        SLIDERS.forEach(function(id) {
            if (typeof data[id] === "number" && isFinite(data[id]))
                $id(id).value = data[id];
        });
        spacingChosen = !!data.spacingChosen;
        showSettings();
    }

    function initSettings() {
        loadSettings();
        $id("settings").addEventListener("input", function(event) {
            if (event.target.id === "lineSpacing")
                spacingChosen = true;
            else if (event.target.name === "prompterStyle")
                styleId = event.target.value;
            else if (event.target.name === "appearance")
                appearance.set(event.target.value);
            showSettings();
        });
        document.querySelector('[name="appearance"][value="' + appearance.get() + '"]').checked = true;
        $id("settings").addEventListener("change", rememberSettings);
        window.addEventListener("pagehide", rememberSettings);

        var open = dataManager.getItem(PANEL_KEY);
        // Tablets held upright don't have room for it, unless it's asked for.
        toggleSettings(!appearance.isPhone() && (open ? open === "open" : window.innerWidth >= 1000 || !appearance.isTouch()));
        $id("toggleSettings").onclick = function() {
            var opening = !$id("settings").classList.contains("open");
            toggleSettings(opening);
            try {
                dataManager.setItem(PANEL_KEY, opening ? "open" : "closed");
            } catch (err) {}
        };
        $id("closeSettings").onclick = function() {
            $id("toggleSettings").click();
            $id("toggleSettings").focus();
        };
        $id("openGuide").onclick = function() {
            scriptManager.openGuide();
            if (appearance.isPhone())
                toggleSettings(false);
        };
        $id("openAbout").onclick = function() {
            $id("aboutDialog").showModal();
        };
    }

    function toggleSettings(open) {
        $id("settings").classList.toggle("open", open);
        $id("toggleSettings").setAttribute("aria-expanded", String(open));
        // The toolbar only fits its buttons again when the window changes.
        window.dispatchEvent(new Event("resize"));
    }

    // From the toolbar's spacing button.
    function openSpacing() {
        toggleSettings(true);
        $id("lineSpacing").focus();
        $id("lineSpacing").scrollIntoView({ block: "center" });
    }

    // Line spacing used to be set on each paragraph. The first time one of those scripts
    // is opened, keep its value as the line spacing.
    function adoptLineSpacing(value) {
        if (spacingChosen)
            return;
        spacingChosen = true;
        $id("lineSpacing").value = value;
        showSettings();
        rememberSettings();
    }

    /* Colour styles */

    function listStyles(selected) {
        var box = $id("prompterStyles");
        styleId = selected;
        box.textContent = "";
        themes.list().forEach(function(theme) {
            var label = document.createElement("label"),
                input = document.createElement("input"),
                sample = document.createElement("span");
            input.type = "radio";
            input.name = "prompterStyle";
            input.value = theme.id;
            input.checked = theme.id === selected;
            input.setAttribute("aria-label", theme.name);
            sample.textContent = "Aa";
            sample.style.color = theme.color;
            sample.style.background = theme.background;
            label.title = theme.name;
            label.append(input, sample);
            box.appendChild(label);
        });
    }

    function openStyleDialog(theme) {
        var dialog = $id("styleDialog"),
            base = theme || themes.get(styleId);

        function preview() {
            $id("stylePreview").style.color = $id("styleColor").value;
            $id("stylePreview").style.background = $id("styleBackground").value;
            document.querySelectorAll("#stylePreview .shade").forEach(function(shade) {
                shade.style.background = $id("styleOverlay").value;
            });
        }

        function finish(selected) {
            dialog.close();
            listStyles(selected);
            showSettings();
            rememberSettings();
        }

        $id("styleDialogTitle").textContent = theme ? "Edit style" : "New style";
        $id("styleName").value = theme ? theme.name : "";
        // Colour inputs only take lower case.
        $id("styleColor").value = base.color.toLowerCase();
        $id("styleBackground").value = base.background.toLowerCase();
        $id("styleOverlay").value = base.overlay.toLowerCase();
        $id("deleteStyle").hidden = !theme;
        $id("styleDialogForm").oninput = preview;
        $id("styleDialogForm").onsubmit = function(event) {
            event.preventDefault();
            var id = theme ? theme.id : "c" + Date.now().toString(36);
            try {
                themes.save({
                    id: id,
                    name: $id("styleName").value.trim() || "Untitled",
                    color: $id("styleColor").value,
                    background: $id("styleBackground").value,
                    overlay: $id("styleOverlay").value
                });
            } catch (err) {
                window.alert("The style could not be saved, because this browser's storage is full.");
                return;
            }
            finish(id);
        };
        $id("deleteStyle").onclick = function() {
            if (window.confirm("Delete the style \u201C" + theme.name + "\u201D?")) {
                themes.remove(theme.id);
                finish(themes.DEFAULT_ID);
            }
        };
        preview();
        dialog.showModal();
        $id("styleName").focus();
    }

    /* Prompting */

    // Hands the settings and the open script to the prompter. Returns false if they don't fit.
    function sendToPrompter() {
        scriptManager.save();
        try {
            saveSettings();
            dataManager.setItem(SESSION_KEY, JSON.stringify({
                html: encodeURIComponent(scriptManager.getContent()),
                start: scriptManager.getStart(),
                voice: $id("followVoice").checked
            }));
        } catch (err) {
            window.alert("There isn't enough space in this browser's storage to prompt this script. Delete old scripts or large images and try again.");
            return false;
        }
        return true;
    }

    function startPrompting() {
        if (prompting || !scriptManager.isReady())
            return;
        var here = $id("primary").value !== "0",
            secondWindow = $id("secondary").value !== "0",
            page = "teleprompter.html" + (debug ? "?debug=1" : "");
        if (!here && !secondWindow) {
            toggleSettings(true);
            window.alert("Nothing to prompt on. Under \u201CScreens\u201D in the settings, turn on this window or a second one.");
            return;
        }
        if (!sendToPrompter())
            return;
        if (secondWindow) {
            prompterWindow = window.open(page, "TelePrompterOutput", "popup,width=" + screen.availWidth + ",height=" + screen.availHeight + ",top=0,left=" + screen.width);
            if (!prompterWindow) {
                window.alert("Your browser blocked the second window. Allow pop-ups for this site and try again.");
                return;
            }
        }
        prompting = true;
        voice.start();
        inFrame = here;
        waiting = [];
        scriptManager.closeList();
        $id("scriptToast").classList.remove("visible");
        $id("prompterControls").hidden = false;
        $id("prompterControls").classList.toggle("external", !here);
        seeking = false;
        showStatus({ progress: 0, playing: true, timeLeft: null });
        showControls();
        $id("updateIt").hidden = here;
        $id("promptIt").disabled = true;
        if (here) {
            $id("teleprompterframe").src = page;
            $id("framecontainer").classList.add("open");
            enterFullscreen();
        }
        focusPrompter();
    }

    function stopPrompting() {
        if (!prompting)
            return;
        waiting = null;
        broadcast({ request: command.close });
        prompting = false;
        voice.stop();
        prompterWindow = null;
        if (inFrame) {
            $id("teleprompterframe").src = "about:blank";
            $id("framecontainer").classList.remove("open");
            exitFullscreen();
        }
        inFrame = false;
        $id("prompterControls").hidden = true;
        $id("promptIt").disabled = false;
        $id("promptIt").focus();
    }

    // Over the script the controls only show up when they're needed.
    function showControls() {
        $id("prompterControls").classList.add("visible");
        clearTimeout(controlsTimer);
        controlsTimer = setTimeout(function() {
            if ($id("prompterControls").matches(":hover, :focus-within"))
                showControls();
            else
                $id("prompterControls").classList.remove("visible");
        }, 3000);
    }

    function showStatus(status) {
        var percentage = Math.round(status.progress * 100),
            seconds = Math.round(status.timeLeft / 1000);
        $id("prompterProgress").setAttribute("aria-valuenow", percentage);
        $id("prompterProgress").setAttribute("aria-valuetext", percentage + "%");
        // Don't move it away from the finger that drags it.
        if (!seeking)
            showProgress(status.progress);
        $id("prompterTime").textContent = status.timeLeft === null ? "\u2013:\u2013\u2013" :
            Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
        $id("playPause").setAttribute("aria-label", status.playing ? "Pause" : "Resume");
        $id("playPause").querySelector("use").setAttribute("href", status.playing ? "#icon-pause" : "#icon-play");
    }

    function showProgress(progress) {
        prompterProgress = progress;
        $id("prompterProgress").style.setProperty("--progress", progress * 100 + "%");
    }

    function seek(progress) {
        progress = Math.min(Math.max(progress, 0), 1);
        showProgress(progress);
        broadcast({ request: command.seek, data: progress });
    }

    // Like the one of a video: click anywhere, or drag it.
    function initProgress() {
        var bar = $id("prompterProgress");
        function seekToPointer(event) {
            var track = bar.getBoundingClientRect();
            seek((event.clientX - track.left) / track.width);
        }
        function stop() {
            if (!seeking)
                return;
            seeking = false;
            if (inFrame)
                focusPrompter();
        }
        bar.addEventListener("pointerdown", function(event) {
            if (event.button)
                return;
            seeking = true;
            bar.setPointerCapture(event.pointerId);
            seekToPointer(event);
        });
        bar.addEventListener("pointermove", function(event) {
            if (seeking)
                seekToPointer(event);
        });
        bar.addEventListener("pointerup", stop);
        bar.addEventListener("pointercancel", stop);
        bar.addEventListener("keydown", function(event) {
            var progress = {
                ArrowLeft: prompterProgress - 0.02,
                ArrowDown: prompterProgress - 0.02,
                ArrowRight: prompterProgress + 0.02,
                ArrowUp: prompterProgress + 0.02,
                PageDown: prompterProgress - 0.1,
                PageUp: prompterProgress + 0.1,
                Home: 0,
                End: 1
            }[event.key];
            if (progress === undefined)
                return;
            event.preventDefault();
            seek(progress);
        });
    }

    function updatePrompter() {
        if (sendToPrompter())
            broadcast({ request: command.update });
    }

    // Keys go to whatever has the focus, so don't leave it on a button.
    function focusPrompter() {
        if (document.activeElement)
            document.activeElement.blur();
        // Until it's loaded, the keys are taken here.
        if (inFrame && !waiting)
            $id("teleprompterframe").focus();
        else if (prompterWindow)
            prompterWindow.focus();
    }

    // "except" is the prompter that already did it.
    function broadcast(message, except) {
        // Still loading: do it as soon as it can.
        if (waiting) {
            waiting.push(message);
            return;
        }
        // Pages opened straight from a disk don't have an origin.
        var origin = location.protocol === "file:" ? "*" : location.origin;
        if (inFrame && $id("teleprompterframe").contentWindow !== except)
            $id("teleprompterframe").contentWindow.postMessage(message, origin);
        // One of them pauses or resumes, and tells the other.
        if (message.request === command.togglePlay && inFrame)
            return;
        if (prompterWindow && !prompterWindow.closed && prompterWindow !== except)
            prompterWindow.postMessage(message, origin);
    }

    // Prompters send their commands here, to be passed on to all of them at once.
    window.addEventListener("message", function(event) {
        if (location.protocol !== "file:" && event.origin !== location.origin)
            return;
        var message = event.data;
        if (prompting && message && (message.status || message.voiceIndex !== undefined)) {
            if (event.source === (inFrame ? $id("teleprompterframe").contentWindow : prompterWindow) ||
                (message.voiceDragged && event.source === prompterWindow))
                voice.update(message);
            if (!message.status) return;
            // With two prompters, follow the one in this window.
            if (event.source === (inFrame ? $id("teleprompterframe").contentWindow : prompterWindow)) {
                if (waiting) {
                    var messages = waiting;
                    waiting = null;
                    messages.forEach(function(earlier) {
                        broadcast(earlier);
                    });
                    if (inFrame)
                        focusPrompter();
                }
                showStatus(message.status);
                if (message.status.active)
                    showControls();
            }
            return;
        }
        if (!prompting || !message || typeof message.request !== "number")
            return;
        if (message.request === command.restoreEditor)
            stopPrompting();
        // There's nothing to keep in sync with a single prompter.
        else if (message.request !== command.iSync && message.request !== command.sync || inFrame && prompterWindow)
            broadcast(message, message.others ? event.source : null);
    });

    function initPrompting() {
        $id("promptIt").onclick = startPrompting;
        $id("closeIt").onclick = stopPrompting;
        $id("updateIt").onclick = updatePrompter;
        initProgress();
        [["useSpeed", function() { voice.useSpeed(); }], ["useVoice", function() { voice.useVoice(); }],
            ["speakEnglish", function() { voice.speak("en"); }], ["speakMandarin", function() { voice.speak("zh"); }]].forEach(function(choice) {
            $id(choice[0]).onclick = function() {
                if (inFrame)
                    focusPrompter();
                choice[1]();
            };
        });
        [["slower", command.decVelocity], ["playPause", command.togglePlay], ["faster", command.incVelocity],
            ["restart", command.restart], ["smallerText", command.decFont], ["largerText", command.incFont]].forEach(function(control) {
            $id(control[0]).onclick = function() {
                broadcast({ request: control[1] });
                if (inFrame)
                    focusPrompter();
            };
        });
    }

    /* Fullscreen */

    function getFullscreenElement() {
        return document.fullscreenElement || document.webkitFullscreenElement;
    }

    function enterFullscreen() {
        var element = document.documentElement,
            request = element.requestFullscreen || element.webkitRequestFullscreen,
            result = request && request.call(element);
        // Not being allowed is fine: it works in the window too.
        if (result && result.catch)
            result.catch(function() {});
    }

    function exitFullscreen() {
        if (getFullscreenElement()) {
            leavingFullscreen = true;
            (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        }
    }

    // Browsers use up the Esc that leaves fullscreen, so the prompter doesn't get it.
    function onFullscreenChange() {
        if (getFullscreenElement())
            return;
        // With touch it's a gesture, that's too easy to make by accident.
        if (!leavingFullscreen && inFrame && window.matchMedia("(pointer: fine)").matches)
            stopPrompting();
        leavingFullscreen = false;
    }

    function toggleFullscreen() {
        if (getFullscreenElement())
            exitFullscreen();
        else
            enterFullscreen();
    }

    // The keyboard of an iPhone or iPad covers the page instead of making it smaller.
    function initTouchKeyboard() {
        var viewport = window.visualViewport;
        if (!viewport || !appearance.isTouch())
            return;
        var tallest = {};
        viewport.addEventListener("resize", function() {
            // Zoomed in with two fingers.
            if (viewport.scale > 1.01)
                return;
            var width = Math.round(viewport.width),
                covered = window.innerHeight - viewport.height > 120;
            tallest[width] = Math.max(tallest[width] || 0, viewport.height);
            document.body.style.height = covered ? viewport.height + "px" : "";
            document.body.classList.toggle("keyboard", covered || editorFocused && tallest[width] - viewport.height > 120);
            if (covered)
                window.scrollTo(0, 0);
            if (editorFocused)
                scriptManager.showCursor();
        });
        tallest[Math.round(viewport.width)] = viewport.height;
    }

    /* Keyboard */

    function onFunctionKey(event) {
        if (event.key === "F11") {
            event.preventDefault();
            toggleFullscreen();
        } else if (event.key === "F8") {
            event.preventDefault();
            if (prompting)
                stopPrompting();
            else
                startPrompting();
        } else
            return false;
        return true;
    }

    function factoryReset() {
        if (!window.confirm("You've pressed F6. Do you want to reset CueCue? You will lose all your scripts, settings and custom styles."))
            return;
        abandoned = true;
        scriptManager.abandon();
        dataManager.clearAll();
        versionStore.clear().catch(console.error).then(function() {
            location.reload();
        });
    }

    function onKeyDown(event) {
        var target = event.target;
        if (event.ctrlKey || event.metaKey || event.altKey || editorFocused ||
            document.querySelector("dialog[open], .tox-dialog") || target.closest && target.closest(".tox"))
            return;
        if (onFunctionKey(event))
            return;
        if (event.key === "Escape") {
            if (prompting)
                stopPrompting();
            else
                scriptManager.closeList();
        } else if (event.key === "F6")
            factoryReset();
        else if (event.key === "F10") {
            debug = !debug;
            console.log("Debug mode: " + debug);
        } else if (prompting && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(target.tagName)) {
            var key = event.key.toLowerCase();
            if (KEYS[key]) {
                event.preventDefault();
                if (KEYS[key] !== command.togglePlay || !event.repeat)
                    broadcast({ request: KEYS[key] });
            } else
                broadcast({ request: command.anchor, data: key });
        }
    }

    function init() {
        initSettings();
        voice = voiceControl(broadcast);
        initPrompting();
        initTouchKeyboard();
        $id("newStyle").onclick = function() {
            openStyleDialog(null);
        };
        $id("editStyle").onclick = function() {
            openStyleDialog(themes.get(styleId));
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("fullscreenchange", onFullscreenChange);
        document.addEventListener("webkitfullscreenchange", onFullscreenChange);
        $id("prompterControls").addEventListener("pointermove", showControls);
        // Keeps the site working offline.
        if ("serviceWorker" in navigator)
            navigator.serviceWorker.register("sw.js").catch(console.warn);
        scriptManager.init();
        scriptEditor.create({
            toggleFullscreen: toggleFullscreen,
            openSpacing: openSpacing,
            onLineSpacing: adoptLineSpacing,
            onChange: scriptManager.onEditorChange,
            onKeyDown: onFunctionKey,
            onFocus: function(focused) {
                editorFocused = focused;
            }
        }).then(scriptManager.start).catch(function(err) {
            console.error(err);
            scriptManager.fail();
        });
    }

    init();
}());
