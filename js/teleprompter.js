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


// Use JavaScript Strict Mode.
"use strict";

// Encapsulate the code in an anonymous self-invoking function.
(function () {
    // Global objects
    var settings, session, prompt, pointer, overlay, overlayFocus, motion, editor, timer, clock;
    // Global variables
    var unit, x, velocity, sensitivity, speedMultip, relativeLimit, steps, play, timeoutStatus, invertedWheel, focus, promptStyleOption, flipV, flipH, fontSize, promptWidth, focusHeight, promptHeight, previousPromptHeight, screenHeight, previousScreenHeight, screenWidth, previousVerticalDisplacementCorrector, startPadding, previousStartPadding, domain, debug, closing, cap, syncDelay,
        ready = false, // Set up, at the start of the script.
        started = false; // Moving, or about to because of a key.

    // Enums
    var command = Object.freeze({
        "incVelocity":1,
        "decVelocity":2,
        "iSync":3,
        "sync":4,
        "togglePlay":5,
        "internalPlay":6,
        "internalPause":7,
        "play":8,
        "pause":9,
        "stopAll":10,
        "incFont":11,
        "decFont":12,
        "anchor":13,
        "close":14,
        "restoreEditor":15,
        "resetTimer":16,
        "nextAnchor":17,
        "previousAnchor":18,
        "fastForward":19,
        "rewind":20,
        "update":21,
        "restart":22,
        "seek":23
    });

    // Global constants
    const transitionDelays = 500,
        timeoutDelay = 250,
        inputCapDelay = 100,
        limit = 2600;
    
    var following = false, marks = [], voiceMotion = null, voiceFrame = 0;

    // Keep the rich DOM untouched. Range measurements are only needed for the
    // current line, and a binary search when the presenter moves by hand.
    function indexVoice() {
        const walker = document.createTreeWalker(prompt, NodeFilter.SHOW_TEXT);
        marks = [];
        let node;
        while ((node = walker.nextNode())) {
            // Chinese is written without spaces: each character is a word, with the punctuation after it.
            for (const match of node.data.matchAll(/\p{Script=Han}[^\s\p{L}\p{N}]*|[^\s\p{Script=Han}]+/gu))
                marks.push({node, offset: match.index, word: match[0]});
        }
        rebaseVoice(true);
    }

    function voiceLayout() {
        const layout = { paragraphs: [], sections: [], markers: [] };
        let block, marker;
        marks.forEach(({node}, i) => {
            const el = node.parentElement;
            const next = el.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,div");
            if (!i || next !== block) {
                layout.paragraphs.push(i);
                if (next && /^H[1-6]$/.test(next.tagName)) layout.sections.push(i);
                block = next;
            }
            const anchor = el.closest("a.marker");
            if (anchor && anchor !== marker) layout.markers.push(i);
            marker = anchor;
        });
        return layout;
    }

    function readingAt(index) {
        const mark = marks[index], line = getCharacter(mark.node, mark.offset);
        return line.top + line.height / 2;
    }

    function rebaseVoice(initial, dragged) {
        if (!following) return;
        setCurrPosStill();
        let lo = 0, hi = marks.length;
        const line = getReadingLine() - parseFloat(getComputedStyle(prompt).fontSize) / 2;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (readingAt(mid) < line) lo = mid + 1;
            else hi = mid;
        }
        editor.postMessage({voiceIndex: Math.min(lo, Math.max(0, marks.length-1)),
            voiceLayout: initial ? voiceLayout() : undefined,
            voiceDragged: !!dragged, voiceWords: initial ? marks.map(m => m.word) : undefined}, getDomain());
    }

    // A drag on the progress bar can produce many seeks per frame. Coalesce
    // them and ignore old recognition until the new reading position is known.
    var voiceSeek = 0;
    function scheduleVoiceRebase() {
        clearTimeout(voiceSeek);
        voiceSeek = setTimeout(function() {
            voiceSeek = 0;
            rebaseVoice(false);
        }, 90);
    }

    function followWord(i, confident) {
        if (!following || voiceSeek || !play || pointer.active || !marks[i]) return;
        const center = readingAt(i);
        const style = getComputedStyle(prompt);
        const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize);
        // Somebody who asked for less motion gets whole lines, instead of a continuous scroll.
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        // Spread a line's travel over its words. Stay within half a line of
        // the focus, even if recognition stops in the middle of a sentence.
        let first = i, last = i;
        if (!still) {
            while (first > 0 && i-first < 80 && Math.abs(readingAt(first-1)-center) < lineHeight*0.4) first--;
            while (last+1 < marks.length && last-i < 80 && Math.abs(readingAt(last+1)-center) < lineHeight*0.4) last++;
        }
        const reading = center + ((i-first+0.5)/(last-first+1)-0.5)*lineHeight;
        // Compare successive targets, not the distance still being eased out.
        const previous = voiceMotion ? voiceMotion.target : getReadingLine();
        if (still || Math.abs(reading - previous) > Math.max(4 * lineHeight, screenHeight)) {
            relocateVoice(center, still);
            return;
        }
        const now = performance.now()/1000;
        if (!voiceMotion) {
            // Whatever else was moving the script stops where it is.
            setCurrPosStill();
            voiceMotion = new VoiceMotion(getReadingLine(), now);
            voiceFrame = requestAnimationFrame(moveWithVoice);
        }
        voiceMotion.line = lineHeight;
        voiceMotion.hear(reading, now, confident);
    }

    // For an intentional seek or a distant recovery, change pages only while
    // invisible. Keep the same focus line on both sides of the transition.
    function relocateVoice(reading, still) {
        const from = getCurrPos(), to = positionOfReading(reading);
        setCurrPosStill(to);
        if (still || Math.abs(to - from) < 1) return;
        const start = getTransform(from), end = getTransform(to);
        const fade = motion = prompt.animate([
            { transform: start, opacity: 1 },
            { transform: start, opacity: 0, offset: 0.42 },
            { transform: end, opacity: 0, offset: 0.43 },
            { transform: end, opacity: 1 }
        ], { duration: 290, easing: "ease-in-out" });
        fade.onfinish = function() {
            if (motion !== fade) return;
            motion = null;
            sendStatus(false);
        };
    }

    function positionOfReading(reading) {
        const line = focusVerticalDisplacementCorrector();
        return clampPosition(flipV ? reading+line-promptHeight : line-reading);
    }

    function moveWithVoice() {
        const now = performance.now()/1000;
        prompt.style.transform = getTransform(positionOfReading(voiceMotion.step(now)));
        if (voiceMotion.settled(now))
            stopVoiceMotion();
        else
            voiceFrame = requestAnimationFrame(moveWithVoice);
    }

    function stopVoiceMotion() {
        cancelAnimationFrame(voiceFrame);
        voiceMotion = null;
    }

    function init() {
        // Local variables
        var flip;

        // Initialize objects
        prompt = document.getElementsByClassName("prompt")[0];
        overlay = document.getElementById("overlay");
        overlayFocus = document.getElementById("overlayFocus");
        clock = document.getElementsByClassName("clock")[0];

        pointer = {};

        // Initialize variables
        // HTTP GET debug option...
        debug = getUrlVars()["debug"];
        // Evaluate it to boolean expresion.
        debug = debug>0||debug=="true";
        // Load debug tools if debug is enabled.
        if (debug) {
            debug = false;
            toggleDebug();
        }

        // Init variables. Do not change these unless you know what you are doing.
        x = 0;
        velocity = 0;
        closing = false;
        cap = false;
        syncDelay = 12;
        
        // Local Storage and Session data
        updateDatamanager();
        // Opened by itself, without anything to prompt.
        if (!settings || !session)
            return;

        // Set initial relative values.
        setFocusHeight();
        setScreenHeight();
        setScreenWidth();
        updateUnit();
        
        // Initialize domain for interprocess communication
        setDomain();

        // Locate and set editor
        if (window.opener)
            editor = window.opener;
        else
            editor = window.parent;
        resetSteps();
        // Animation settings
        following = !!session.voice;
        play = true;
        // Get focus mode
        focus = settings.data.focusMode;

        timer = new PromptTimer(clock);
        // Get and set prompter text
        updateContents();
        setPromptHeight();
        
        // Get prompter style
        promptStyleOption = settings.data.prompterStyle;
        // Get flip settings
        if (inIframe())
            flip = settings.data.primary;
        else
            flip = settings.data.secondary;
        
        // Initialize flip values
        flipH = false;
        flipV = false;
        // Set flip values to prompter settings
        switch (flip) {
            case 2:
                flipH = true;
                break;
            case 3:
                flipV = true;
                break;
            case 4:
                flipH = true;
                flipV = true;
                break;
        }
        // Set focus area according to settings.
        switch (focus) {
            case 1:
                if (flipV)
                    document.querySelector("#overlayBottom").classList.add("disable");
                else
                    document.querySelector("#overlayTop").classList.add("disable");
                break;
            case 2:
                if (flipV)
                    document.querySelector("#overlayTop").classList.add("disable");
                else
                    document.querySelector("#overlayBottom").classList.add("disable");
                break;
            case 4:
                document.querySelector("#touchOverlay").classList.add("hide");
            case 3:
                document.querySelector("#overlay").classList.add("hide");
                break;
        }
        prompt.classList.toggle("readBottom", focus === 2);
        // Set flip and styles to values from settings.
        setFlips();
        themes.apply( promptStyleOption, document.getElementById("promptcontainer") );

        // Wheel settings
        invertedWheel = false;//settings.data.invertedWheel;

        // Add pointer controls
        // Stop animation while pressing on the screen, resume on letting go.
        var touchOverlay = document.getElementById("touchOverlay");
        touchOverlay.addEventListener( "pointerdown", pointerActive );
        touchOverlay.addEventListener( "pointerup", pointerInactive );
        touchOverlay.addEventListener( "pointerleave", pointerInactive );
        touchOverlay.addEventListener( "pointermove", pointerMove );

        keepScreenOn();
        placeAtStart();
        ready = true;
        if (following) {
            // Voice mode waits at the focus instead of scrolling through lead-in space.
            if (focus === 1) {
                const shift = startPadding - focusVerticalDisplacementCorrector() + focusHeight/3;
                setCurrPosStill(clampPosition(getCurrPos() + (flipV ? shift : -shift)));
            }
            startMoving();
            indexVoice();
            resumeAnimation();
        }
        setInterval(sendStatus, 250, false);
        // The editor waits for this to pass on the keys pressed meanwhile.
        sendStatus(false);

        // Wait a moment to prevent possible asynchronic CSS issues.
        window.setTimeout( function() {
            if (!started) {
                setScreenHeight();
                setPromptHeight();
                placeAtStart();
            }

            window.setTimeout( function() {
                // Unless it was already started by hand.
                if (started)
                    return;
                startMoving();
                resumeAnimation();
            },transitionDelays*4.2);

        }, 750);
    }

    function placeAtStart() {
        setPromptHeight();
        // If flipped vertically, set start at inverted top.
        var distance = getStartDistance();
        setCurrPosStill(clampPosition(flipV ? -promptHeight+screenHeight+distance : -distance));
        rememberSizes();
    }

    // From the first line to the one at the top of the editor, which is told by the
    // number of characters before it, without spaces.
    function getStartDistance() {
        var left = session.start,
            walker = document.createTreeWalker(prompt, NodeFilter.SHOW_TEXT),
            node, i;
        if (!(left > 0))
            return 0;
        while ((node = walker.nextNode())) {
            for (i = 0; i < node.length; i++)
                if (!/[\s\uFEFF]/.test(node.data[i]) && left-- === 0)
                    return getCharacter(node, i).top-startPadding;
        }
        return promptHeight;
    }

    // Used to find the place again when the screen or the script change size.
    function rememberSizes() {
        previousPromptHeight = promptHeight;
        previousScreenHeight = screenHeight;
        previousStartPadding = startPadding;
        previousVerticalDisplacementCorrector = focusVerticalDisplacementCorrector();
    }

    // The speed it starts with, when it isn't moving yet.
    function startMoving() {
        started = true;
        if (velocity === 0) {
            x = 2;
            updateVelocity();
        }
    }

    function updateDatamanager() {
        settings = dataManager.getJSON('IFTeleprompterSettings');
        session = dataManager.getJSON('IFTeleprompterSession');
        // Ensure content is being passed
        // console.log(session);
    }

    function updateContents() {
        // 
        // prompt = document.getElementsByClassName("prompt")[0];
        // overlay = document.getElementById("overlay");
        // overlayFocus = document.getElementById("overlayFocus");
        // 
        if (debug) console.log("Updating prompter");
        updateDatamanager();
        var oldFontSize = fontSize,
            oldPromptWidth = promptWidth;
        fontSize = settings.data.fontSize/100;
        speedMultip = settings.data.speed;
        sensitivity = settings.data.acceleration;
        promptWidth = settings.data.promptWidth;
        prompt.style.setProperty("--line-spacing", settings.data.lineSpacing || 1.1);
        prompt.style.setProperty("--break-spacing", settings.data.breakSpacing || 1.1);
        prompt.innerHTML = decodeURIComponent(session.html);
        // If updating font, update it and resync
        if (oldFontSize !== fontSize)
            updateFont();
        if (oldPromptWidth !== promptWidth)
            updateWidth();
        // If screen is vertically flipped, resync
        else if (flipV) {
            onResize();
            window.setTimeout(onResize, transitionDelays*1.1);
        }
        setPromptHeight();
        updateVelocity();
        
        // Enable timer
        if (settings.data.timer===true) {
            timer.start();
            clock.style.opacity = '1';
        }
        else {
            clock.style.opacity = '0';
            setTimeout(function() {
                timer.reset();
                timer.stop();
            }, 800);
        }
    }

    function pointerActive(event) {
        if (!pointer.active) {
            if (debug) console.log("Pointer active") && false;
            // Right away here, and through the editor on the other screen.
            localPauseAnimation();
            editor.postMessage( {'request':command.internalPause,'others':true}, getDomain() );
            pointer.prompterstart = getCurrPos();
            pointer.startposition = event.clientY;
            pointer.previousposition = pointer.startposition;
            pointer.active = true;
        }
    }

    function pointerInactive() {
        if (pointer.active) {
            // A click or a tap, instead of dragging the script.
            if ( !pointer.moved ) {
                pointer.active = false;
                toggleAnimation();
                return;
            }
            if (debug) console.log("Pointer inactive") && false;
            pointer.moved = false;
            pointer.active = false;
            rebaseVoice(false, true);
            //letGoAnimation();
            timeout(0, syncPrompters);
            startMoving();
            internalPlayAnimation();
        }
    }

    function letGoAnimation() {
        var fallPosition = getCurrPos()+pointer.delta*9,
            fallDelay = pointer.delta*1000;
        animate(fallDelay, fallPosition, "ease-out");
    }

    function pointerMove(event) {
        if (pointer.active) {
            // Get current point location
            var argument,
                pointerCurrPos = event.clientY,
                distance = pointerCurrPos-pointer.startposition;
            // Fingers are never completely still.
            if (!pointer.moved && Math.abs(distance) < 8)
                return;
            pointer.moved = true;
            pointer.delta = pointerCurrPos-pointer.previousposition;
            pointer.deltaTime = pointer.deltaTime;
            argument = pointer.prompterstart+distance;
            // Update previous position value.
            pointer.previousposition = pointerCurrPos;
            // Debug info
            if (debug) console.log("Pointer start: "+pointer.startposition+"\nPointer at: "+pointerCurrPos+"\nDistance: "+distance+"\nDelta: "+pointer.delta) && false;
            // Move to pointed position.
            setCurrPosStill(argument);
        }
    }

    /*
    function atRest() {
        if (debug) console.log("At rest") && false;
        requestAnimationFrame(restorePointer);
        syncPrompters();
        internalPlayAnimation();
    }

    function restorePointer() {
        if (debug) console.log("Restoring pointer position") && false;
        setCurrPosStill( getCurrPos()-getCurrPos( document.getElementById("prompt") ) );
        setCurrPosStill( 0, document.getElementById("prompt") );
    }
    */

    function toggleDebug() {
        // I do these the long way because debug could also be a numeric.
        if (debug) {
            debug = false;
            console.log("Leaving debug mode.");
        }
        else {
            debug = true;
            console.log("Entering debug mode.");
        }
    }

    function restoreRequest() {
        // "closing" mutex prevents infinite loop.
        if (debug) console.log("Restore request.") && false;
        // If we have normal access to the editor, request it to restore the prompters.
        if (editor)
            editor.postMessage( {'request':command.restoreEditor}, getDomain() );
        // In all cases, clean emulated session storage before leaving.
        dataManager.removeItem('IFTeleprompterSession');
    }

    function closeInstance() {
        if (!closing) {
            closing = true;
            // Finally, close this window or clear iFrame. The editor must not be the one who closes cause it could cause an infinite loop.
            if ( inIframe() ) {
                if (debug) console.log("Closing iFrame prompter.") && false;
                document.location = "about:blank";//"blank.html";
            }
            else {
                if (debug) console.log("Closing window prompter.") && false;
                window.close();
            }
        }
    }

    // On close
    window.addEventListener("beforeunload", restoreRequest);

    function setDomain() {
        // Pages opened straight from a disk don't have an origin.
        domain = location.protocol === "file:" ? "*" : location.origin;
    }

    function getDomain() {
        return domain;
    }

    function setFlips() {
        //dev@javi: Add support for real-time flipping.
        // Both flips
        if (flipH&&flipV) {
            prompt.classList.add("flipHV");
            clock.classList.add("flipHV");
        }
        // Vertical flip
        else if (flipV) {
            prompt.classList.add("flipV");
            clock.classList.add("flipV");
        }
        // Horizontal flip
        else if (flipH) {
            prompt.classList.add("flipH");
            clock.classList.add("flipH");
        }
    }

    function syncPrompters() {
        editor.postMessage( {'request':command.sync,'data':getProgress()}, getDomain() );
    }

    function instaSync() {
        if (steps>syncDelay)
            editor.postMessage( {'request':command.iSync,'data':getProgress()}, getDomain() );
    }

    function updateVelocity() {
        // (|x|^sensitivity) * (+|-)
        velocity = speedMultip*Math.pow(Math.abs(x),sensitivity)*(x>=0?1:-1);
        if (debug) setTimeout( function(){ console.log("Velocity: "+velocity); }), 0;
    }
    
    function atEnd() {
        var flag;
        if (flipV)
            flag = getCurrPos() >= 0;
        else
            flag = getCurrPos() <= -(promptHeight-screenHeight);
        if (debug&&flag) console.log("At top") && false;
        return flag;
    }

    function atStart() {
        var flag;
        if (flipV)
            flag = getCurrPos() <= -(promptHeight-screenHeight);
        else
            flag = getCurrPos() >= 0;
        if (debug&&flag) console.log("At bottom") && false;
        return flag;
    }

    function stopAll() {
        editor.postMessage( {'request':command.stopAll}, getDomain() );
    }

    function stopInstance() {
        x=0;
        updateVelocity();
        resumeAnimation();
        timer.stop();
    }

    function onMotionEnd() {
        if (atStart()||atEnd()) {
            stopAll();
            timer.stop();
        }
    }

    // Gets variables from HTTP GET.
    function getUrlVars() {
        var vars = {};
        var parts = window.location.href.replace(/[?&]+([^=&]+)=([^&]*)/gi, function(m,key,value) {
            vars[key] = value;
        });
        return vars;
    }
/*
    function getAspectRatio() {
        return screenWidth/screenHeight;
    }
*/
    // Solve for time to reach end.
    function getRemainingTime( destination, currPos ) {
        return (velocity ? Math.abs(1000*(destination-currPos)/(velocity*unit)) : 0 );
    }

    function setScreenHeight( ) {
        screenHeight = overlay.clientHeight;
    }

    function setScreenWidth( ) {
        screenWidth = overlay.clientWidth;
    }

    function setPromptHeight( ) {
        promptHeight = prompt.clientHeight;
        startPadding = parseFloat(getComputedStyle(prompt).paddingTop) || 0;
    }

    function setFocusHeight( ) {
        if (overlayFocus!==undefined)
            focusHeight = overlayFocus.clientHeight;
        else
            focusHeight = 0;
    }
    
    function getCurrPos(obj) {
        // There's more than a way to calculate the current position.
        // This is the original method, slower and more reliable. Used only for Intergalactic Style, where the other method fails.
        if (promptStyleOption===4) {
            if (!obj)
                obj=prompt;
            var computedStyle = window.getComputedStyle(obj, null),
                theMatrix = computedStyle.getPropertyValue("transform"),
            // Reading data from matrix.
                mat = theMatrix.match(/^matrix3d\((.+)\)$/);
            if (mat) return parseFloat(mat[1].split(', ')[13]);
                mat = theMatrix.match(/^matrix\((.+)\)$/);
            return mat ? parseFloat(mat[1].split(', ')[5]) : 0;
        }
        // This method is faster, and it's prefered because it generates less lag. Unfortunatelly it fails to calculate in 3D space.
        else
            return prompt.getBoundingClientRect().top;
    }

    function setCurrPosStill( theCurrPos ) {
        if (theCurrPos===undefined)
            theCurrPos = getCurrPos();
        stopVoiceMotion();
        prompt.style.transform = getTransform(theCurrPos);
        if (motion) {
            motion.cancel();
            motion = null;
        }
    }

    function getTransform( position ) {
        return 'translateY('+position+'px) scale('+(flipH?-1:1)+','+(flipV?-1:1)+')';
    }

    function getDestination( currPos ) {
        // Set animation destination
        var whereTo;
        if (velocity>0) {
            if (flipV)
                whereTo = 0;
            else
                whereTo = -(promptHeight-screenHeight);
        }
        else if (velocity<0) {
            if (flipV)
                whereTo = -(promptHeight-screenHeight);
            else
                whereTo = 0;
        }
        else
            // Destination equals current position in animation.
            whereTo = currPos;
        return whereTo;
    }

    function resumeAnimation() {
        // Resumes animation with new destination and time values.
        if (play) {
            // Restart timer.
            timer.start();
            if (following) return;
            // Get new style variables.
            var currPos = getCurrPos(),
                destination = getDestination(currPos),
                time = getRemainingTime(destination, currPos);
            animate( time, destination );
        }
    }

    function animate( time, destination, curve ) {
        // If no curve parameter, default to linear. This is the equivalent of a function overload.
        if (curve===undefined)
            curve = 'linear';
        if (!(time>0)) {
            setCurrPosStill(destination);
            return;
        }
        // Retain current position.
        var currPos = getCurrPos();
        setCurrPosStill(currPos);
        motion = prompt.animate(
            [ { transform: getTransform(currPos) }, { transform: getTransform(destination) } ],
            { duration: time, easing: curve, fill: "forwards" }
        );
        // Count from the frame on screen. It would skip one otherwise, at each change of speed.
        if (document.timeline && document.timeline.currentTime !== null)
            motion.startTime = document.timeline.currentTime;
        motion.onfinish = onMotionEnd;
    }

    function focusVerticalDisplacementCorrector() {
        if (following && focus === 3) return screenHeight/2;
        var vDisp;
        switch (focus) {
            // "None" syncs to top.
            case 3:
            // Sync to "Top".
            case 1:
                vDisp = focusHeight/2;
                break;
            // Sync to "Bottom".
            case 2:
                vDisp = screenHeight-focusHeight/2;
                break;
            // Sync to "Center" by default
            default:
                // If center and flip. Take a little above center
                vDisp = screenHeight/2;
                break;
        }
        //if (debug) window.setTimeout( function() { console.log("Vertical displacement: "+vDisp) && false; };
        return vDisp;
    }

    function moveToCSSAnchor( theAnchor ) {
        var jump;
        if (flipV)
            jump = -promptHeight+document.getElementById(theAnchor).offsetTop + screenHeight-focusVerticalDisplacementCorrector();
        else
            jump = -document.getElementById(theAnchor).offsetTop + focusVerticalDisplacementCorrector();
        if (debug) console.log("Jumped to: "+jump) && false;
        // Jump to anchor
        animate(0, jump);
        // Resume animation
        resumeAnimation();
    }

    function internalMoveToAnchor( theAnchor ) {
        // Proceed to anchor only if anchor is valid.
        if ( document.getElementById( theAnchor ) )
            moveToCSSAnchor( theAnchor );
        else
            if (debug) console.log("Invalid Anchor") && false;
    }
    
    function moveToAnchor( theAnchor ) {
        editor.postMessage( {'request':command.anchor,'data':theAnchor}, getDomain() );
    }

    function moveToNextAnchor( theAnchor ) {
        editor.postMessage( {'request':command.anchor,'data':theAnchor}, getDomain() );
    }

    function internalMoveToNextAnchor(next) {
        const anchors = document.getElementsByTagName("a"),
              currPos = -getCurrPos(),
              verticalDisplacement = focusVerticalDisplacementCorrector();
        let jump = 0;
        if (debug) console.log("currPos", currPos);
        if (next)
            // Check flipV before loop to reduce cycles.
            if (flipV) {
                jump = -promptHeight + screenHeight;
                for (let i=0; i<anchors.length; i++) {
                    if (debug) console.log("i", i);
                    if (debug) console.log('offsetTop', anchors[i].offsetTop);
                    if (promptHeight - anchors[i].offsetTop + verticalDisplacement - screenHeight < currPos) {
                        jump = -promptHeight + anchors[i].offsetTop + screenHeight - verticalDisplacement;
                        break;
                    }
                }
            }
            else
                for (let i=0; i<anchors.length; i++) {
                    if (debug) console.log("i", i);
                    if (debug) console.log('offsetTop', anchors[i].offsetTop);
                    if (anchors[i].offsetTop - verticalDisplacement > currPos) {
                        jump = -anchors[i].offsetTop + verticalDisplacement;
                        break;
                    }
                }
        else {
            // Add width based padding when jumping to previous evaluations.
            const padding = x&&!next>=0?screenWidth/4.8:0;
            if (flipV) {
                jump = -promptHeight + screenHeight;
                for (let i=anchors.length-1; i>=0; i--) {
                    if (debug) console.log("i", i);
                    if (debug) console.log('offsetTop', anchors[i].offsetTop);
                    if (promptHeight - anchors[i].offsetTop + verticalDisplacement - screenHeight - padding - 1 > currPos) {
                        jump = -promptHeight + anchors[i].offsetTop + screenHeight - verticalDisplacement;
                        break;
                    }
                }
            }
            else
                for (let i=anchors.length-1; i>=0; i--) {
                    if (debug) console.log("i", i);
                    if (debug) console.log('offsetTop', anchors[i].offsetTop);
                    if (anchors[i].offsetTop - verticalDisplacement + padding < currPos) {
                        jump = -anchors[i].offsetTop + verticalDisplacement;
                        break;
                    }
                }
        }
        // Move within movable area or from top to start.
        if (!flipV && jump < 0 || flipV && jump > -promptHeight + screenHeight || !flipV && !next || flipV && !next ) {
            animate(0, jump);
            resumeAnimation();
            timeout(0.5, syncPrompters);
        }
    }

    function internalFastForward() {
        const currPos = getCurrPos();
        if (flipV) {
            if (currPos < 0 - screenHeight * 0.5) {
                const nextPos = currPos + screenHeight/2;
                animate(0, nextPos);
                resumeAnimation();
                timeout(0.5, syncPrompters);
            }
        }
        else
            if (currPos > -promptHeight + screenHeight*1.5) { // < 0 || flipV && jump > -promptHeight + screenHeight || !flipV && !next || flipV && !next ) {
                const nextPos = currPos - screenHeight/2;
                animate(0, nextPos);
                resumeAnimation();
                timeout(0.5, syncPrompters);
            }
    }

    function internalRewind() {
        const currPos = getCurrPos();
        if (flipV) {
            if (currPos > -promptHeight + screenHeight*1.5) { // < 0 || flipV && jump > -promptHeight + screenHeight || !flipV && !next || flipV && !next ) {
                const nextPos = currPos - screenHeight/2;
                animate(0, nextPos);
                resumeAnimation();
                timeout(0.5, syncPrompters);
            }
        }
        else 
            if (currPos < 0 - screenHeight * 0.5) { // < 0 || flipV && jump > -promptHeight + screenHeight || !flipV && !next || flipV && !next ) {
                const nextPos = currPos + screenHeight/2;
                animate(0, nextPos);
                resumeAnimation();
                timeout(0.5, syncPrompters);
            }
    }

    // Update unit and unit related measurements
    function updateUnit() {
        unit = focusHeight/80;
        relativeLimit = limit*unit;
        if (debug) setTimeout( function(){ console.log("Unit updated: "+unit) && false; });
        resumeAnimation();
    }

    function animationTimeout(time, func) {
        internalPauseAnimation();
        timeout(time, func);
    }

    function timeout( time, func ) {
        // If a timeout is already executing, reset it.
        if (timeoutStatus)
            window.clearTimeout(timeoutStatus);
        // Set: Wait time second before resuming animation
        timeoutStatus = window.setTimeout(func, time);
    }

    function getProgress() {
        // The "previous" values used in getProgress are consistant values that update only during resize or screen rotate.
        // By using these we are able to recalculate position on correctVerticalDisplacement() and improve performance.
        // Solve for the part of the text, without the space around it, that's before the reading line.
        var progress,
            currPos = getCurrPos(),
            textHeight = previousPromptHeight-previousStartPadding-previousScreenHeight;
        if (flipV)
            progress = (previousPromptHeight+currPos+previousVerticalDisplacementCorrector-previousScreenHeight-previousStartPadding)/textHeight;
        else
            progress = (previousVerticalDisplacementCorrector-currPos-previousStartPadding)/textHeight;
        if (debug) { console.log("Progress:") && false; console.log(progress) && false; }
        return progress;
    }
        
    // The opposite of getProgress, with the current sizes.
    function getPositionAt(progress) {
        var valToCenterAtFocusArea = focusVerticalDisplacementCorrector(),
            distance = progress*(promptHeight-startPadding-screenHeight)+startPadding;
        if (flipV)
            return distance-promptHeight-valToCenterAtFocusArea+screenHeight;
        return valToCenterAtFocusArea-distance;
    }

    // Wait timeoutDelay after calling event before continuing.
    function correctVerticalDisplacement(percentage, transitionDelay) {
        var delay;
        if (transitionDelay===undefined) {
            transitionDelay = transitionDelays;
            delay = timeoutDelay;
        }   
        else
            delay = transitionDelay/2;
        setPromptHeight();
        // setFocusHeight();
        setScreenHeight();
        // internalPauseAnimation();
        animationTimeout( delay, function() {
            // Get current screen settings. To be used multiple times.
            var updatedPos;
            if (percentage===undefined)
                percentage = getProgress();
            updatedPos = getPositionAt(percentage);
            // Update "previous" values to current ones.
            rememberSizes();
            // Reset steps
            resetSteps();
            // Correct vertical displacement with a smooth animation.
            animate( transitionDelay, updatedPos, 'ease' );
            // After that animation is done...
            window.setTimeout( function() {
                // Check if current position is out of bounds and if it is, correct it.
                var currPos = getCurrPos(),
                    maxPos = -(promptHeight-screenHeight);
                if ( currPos>0 ) {
                    animate( 0, 0 );
                    syncPrompters();
                }
                else if ( currPos<maxPos ) {
                    animate( 0, maxPos );
                    stopAll();
                    syncPrompters();
                }
                // Then resume prompter playback.
                internalPlayAnimation();
            }, transitionDelay );
        });
    }

    function onResize() {
        if (debug) console.log("Resize") && false;
        var progress = ready ? getProgress() : 0;
        // In case of resolution change, update density unit.
        setPromptHeight();
        setFocusHeight();
        setScreenHeight();
        setScreenWidth();
        updateUnit();
        if (!ready)
            return;
        if (!started) {
            placeAtStart();
            return;
        }
        // Without pausing: going fullscreen also resizes it, while the first key is pressed.
        var position = getPositionAt(progress);
        rememberSizes();
        setCurrPosStill(clampPosition(position));
        resumeAnimation();
    }
    window.addEventListener("resize", onResize, false);

    window.addEventListener("orientationchange", function() {
        //http://stackoverflow.com/questions/5284878/how-do-i-correctly-detect-orientation-change-using-javascript-and-phonegap-in-io
        if (debug) console.log("Orientation Change") && false;
        onResize();
    }, false);

    window.addEventListener("wheel", function(event) {
        if (debug) console.log(event);
        if (invertedWheel) {
            if (event.deltaY>0)
                increaseVelocity();
            else
                decreaseVelocity();
        }
        else {
            if (event.deltaY>0)
                decreaseVelocity();
            else
                increaseVelocity();
        }
        event.preventDefault();
    }, { passive: false });

    // CONTROL RELATED FUNCTIONS

    // FONT SIZE

    function increaseFontSize() {
        editor.postMessage( {'request':11, 'data':getProgress()}, getDomain() );
    }
    function decreaseFontSize() {
        editor.postMessage( {'request':12, 'data':getProgress()}, getDomain() );
    }

    function internalIncreaseFontSize() {
        changeFontSize(Math.min(fontSize+0.04, 2.5));
    }

    function internalDecreaseFontSize() {
        changeFontSize(Math.max(fontSize-0.04, 0.2));
    }

    // The words being read stay where they are, although the lines before them change.
    function changeFontSize(size) {
        var place = getReadingPlace();
        fontSize = size;
        prompt.style.fontSize = fontSize+'em';
        overlayFocus.style.fontSize = fontSize+'em';
        setPromptHeight();
        setFocusHeight();
        unit = focusHeight/80;
        relativeLimit = limit*unit;
        rememberSizes();
        setCurrPosStill(clampPosition(getPositionOf(place)));
        resumeAnimation();
        sendStatus(false);
    }

    function clampPosition(position) {
        return Math.min(Math.max(position, Math.min(screenHeight-promptHeight, 0)), 0);
    }

    // Distances from the start of the script, also when it's flipped.
    function getLine(range) {
        var rect = range.getBoundingClientRect(),
            script = prompt.getBoundingClientRect();
        return {
            top: flipV ? script.bottom-rect.bottom : rect.top-script.top,
            height: rect.height
        };
    }

    function getReadingLine() {
        var line = focusVerticalDisplacementCorrector();
        return flipV ? promptHeight+getCurrPos()-line : line-getCurrPos();
    }

    function getReadingPlace() {
        var reading = getReadingLine(),
            walker = document.createTreeWalker(prompt, NodeFilter.SHOW_TEXT),
            range = document.createRange(),
            before = null,
            node, line;
        while ((node = walker.nextNode())) {
            range.selectNodeContents(node);
            line = getLine(range);
            if (!node.length || !line.height)
                continue;
            if (line.top+line.height > reading)
                break;
            before = node;
        }
        // Past the last line.
        if (!node)
            return { fromEnd: promptHeight-reading };
        // Before the first line.
        if (!before && line.top > reading)
            return { fromStart: reading };
        // The middle of the line, since that's what moves the least when the lines change.
        var first = findCharacter(node, function(character) {
                return character.top+character.height > reading;
            }),
            top = getCharacter(node, first).top,
            last = findCharacter(node, function(character) {
                return character.top > top+character.height/2;
            }),
            offset = Math.floor((first+last)/2);
        line = getCharacter(node, offset);
        return { node: node, offset: offset, lines: (reading-line.top)/line.height };
    }

    function getCharacter(node, offset) {
        var range = document.createRange();
        offset = Math.min(offset, node.length-1);
        range.setStart(node, offset);
        range.setEnd(node, offset+1);
        return getLine(range);
    }

    // The first character for which it's true, since they're in order.
    function findCharacter(node, isAfter) {
        var low = 0,
            high = node.length;
        while (low < high) {
            var middle = (low+high)>>1,
                probe = middle,
                character = getCharacter(node, probe);
            // Spaces where a line wraps may not have a size. The next character tells.
            while (!character.height && ++probe < high)
                character = getCharacter(node, probe);
            if (probe === high || isAfter(character))
                high = middle;
            else
                low = probe+1;
        }
        return Math.min(low, node.length-1);
    }

    function getPositionOf(place) {
        var reading, line;
        if (place.node) {
            line = getCharacter(place.node, place.offset);
            reading = line.top+place.lines*line.height;
        }
        else
            reading = place.fromEnd === undefined ? place.fromStart : promptHeight-place.fromEnd;
        line = focusVerticalDisplacementCorrector();
        return flipV ? reading+line-promptHeight : line-reading;
    }

    function updateFont() {
        prompt.style.fontSize = fontSize+'em' ;
        overlayFocus.style.fontSize = fontSize+'em' ;
        onResize();
    }

    function updateWidth() {
        prompt.style.width = promptWidth+"vw";
        prompt.style.left = 50-promptWidth/2+"vw";
        // prompt.style.right = 50-promptWidth/2+"%";
        onResize();
    }

    function decreaseVelocity() {
        editor.postMessage( {'request':2,'data':getProgress()}, getDomain() );
    }

    function increaseVelocity() {
        editor.postMessage( {'request':1,'data':getProgress()}, getDomain() );
    }

    function incSteps() {
        steps++;
        if (steps>140)
            instaSync();
        timeout(250, instaSync);
    }

    function resetSteps() {
        steps = 0;
    }

    function internalDecreaseVelocity() {
        // There's nothing to slow down yet.
        if (!started)
            return;
        if (!atStart()) {
            if (velocity>relativeLimit*-1) {
                x--;
                updateVelocity();
                resumeAnimation();
                incSteps();
            }
        }
        else
            stopAll();
    }

    function internalIncreaseVelocity() {
        if (!atEnd()) {
            if (velocity<relativeLimit) {
                if (!started)
                    startMoving();
                x++;
                updateVelocity();
                resumeAnimation();
                incSteps();
            }
        }
        else
            stopAll();
    }

    function toggleAnimation() {
        // Not moving yet, or stopped, is the same as paused for who presses the key.
        if ( play && velocity !== 0 ) {
            setPlaying(false);
            // Two screens stop at the same place.
            editor.postMessage( {'request':command.pause,'data':getProgress(),'others':true}, getDomain() );
        }
        else if ( !(atEnd() && x >= 0) ) {
            setPlaying(true);
            editor.postMessage( {'request':command.play,'others':true}, getDomain() );
        }
    }

    function setPlaying(playing) {
        if (playing) {
            play = true;
            startMoving();
            localPlayAnimation();
        }
        else {
            localPauseAnimation();
            play = false;
        }
        sendStatus(false);
    }

    function playAnimation() {
        editor.postMessage( {'request':command.play}, getDomain() );
        if (debug) console.log("Playing") && false;
    }
    
    function internalPauseAnimation() {
        editor.postMessage( {'request':command.internalPause}, getDomain() );
    }

    function internalPlayAnimation() {
        editor.postMessage( {'request':command.internalPlay}, getDomain() );
    }

    function localPauseAnimation() {
        animate(0, getCurrPos());
        timer.stop();
    }

    function localPlayAnimation() {
        resumeAnimation();
    }

    function resetTimer() {
        editor.postMessage( {'request':command.resetTimer}, getDomain() );
    }

    function internalResetTimer() {
        timer.reset();
        playAnimation();
        if (debug) console.log("Timer reset.");
    }

    function listener(event) {
        // Message data. Uncommenting will give you valuable information and decrease performance dramatically.
        /*
        setTimeout(function() {
            if (debug) {
                console.log("Editor:") && false;
                console.log(event) && false;
            }
        }, 0);
        */
        // Only the editor controls the prompter, and not other sites that open or embed it.
        if (event.source === editor && (domain === "*" || event.origin === domain)) {
            // Act according to the message.
            var message = event.data;
            if (message.voiceOff && following) {
                following = false;
                rememberSizes();
                marks = [];
                resumeAnimation();
                return;
            }
            if (message.voiceOn) {
                if (!following && ready) {
                    setCurrPosStill();
                    following = true;
                    startMoving();
                    indexVoice();
                    resumeAnimation();
                    sendStatus(false);
                }
                return;
            }
            if (following && message.voiceJump !== undefined && marks[message.voiceJump]) {
                clearTimeout(voiceSeek);
                voiceSeek = 0;
                relocateVoice(readingAt(message.voiceJump), matchMedia("(prefers-reduced-motion: reduce)").matches);
                sendStatus(false);
                return;
            }
            if (following && typeof message.voicePlay === "boolean") {
                if (play !== message.voicePlay) setPlaying(message.voicePlay);
                return;
            }
            if (message.voiceWord !== undefined) return followWord(message.voiceWord, message.confident);
            if (following && (message.request === command.incVelocity || message.request === command.decVelocity)) return;
            if (following && [command.seek, command.restart, command.fastForward, command.rewind,
                command.anchor, command.nextAnchor, command.previousAnchor].includes(message.request))
                scheduleVoiceRebase();
            // Limits how fast the speed changes while holding a key.
            if (message.request===command.incVelocity||message.request===command.decVelocity) {
                if (cap)
                    return;
                setCap();
            }
            switch (message.request) {
                case 1 :
                    internalIncreaseVelocity();
                    //requestAnimationFrame(internalIncreaseVelocity);
                    break;
                case 2 :
                    internalDecreaseVelocity();
                    //requestAnimationFrame(internalDecreaseVelocity);
                    break;
                case command.iSync :
                    requestAnimationFrame(function(){
                        correctVerticalDisplacement(message.data,0);
                    });
                    break;
                case command.sync :
                    requestAnimationFrame(function(){
                        correctVerticalDisplacement(message.data);
                    });
                    break;
                case command.stopAll :
                    requestAnimationFrame(stopInstance);
                    break;
                case command.play :
                    setPlaying(true);
                    break;
                case command.internalPlay :
                    requestAnimationFrame(localPlayAnimation);
                    break;
                case command.pause :
                    setPlaying(false);
                    if (message.data !== undefined)
                        correctVerticalDisplacement(message.data,0);
                    break;
                case command.internalPause :
                    requestAnimationFrame(localPauseAnimation);
                    break;
                case command.togglePlay :
                    toggleAnimation();
                    break;
                case command.resetTimer :
                    internalResetTimer();
                    break;
                case command.anchor :
                    requestAnimationFrame(function(){
                        internalMoveToAnchor(message.data);
                    });
                    break;
                case command.incFont :
                    internalIncreaseFontSize();
                    break;
                case command.decFont :
                    internalDecreaseFontSize();
                    break;
                case command.update :
                    updateContents();
                    if (following) indexVoice();
                    break;
                case command.close :
                    closeInstance();
                    break;
                case command.nextAnchor :
                    internalMoveToNextAnchor(true);
                    break;
                case command.previousAnchor :
                    internalMoveToNextAnchor(false);
                    break;
                case command.fastForward :
                    internalFastForward();
                    break;
                case command.restart :
                    internalRestart();
                    break;
                case command.seek :
                    internalSeek(message.data);
                    break;
                case command.rewind :
                    internalRewind();
                    break;
                default :
                    // Notify unknown message received.
                    if (debug) console.log("Unknown post message received: "+message.request) && false;
            }
        }
    }

    // Initialize postMessage event listener.
    addEventListener("message", listener, false);

    function resetCap() {
        cap = false;
    }

    function setCap() {
        cap = true;
        setTimeout(resetCap, inputCapDelay);
    }

    function internalRestart() {
        animate(0, flipV ? -promptHeight+screenHeight : 0);
        timer.reset();
        play = true;
        started = true;
        if (x < 1)
            x = 2;
        updateVelocity();
        resumeAnimation();
        timeout(0.5, syncPrompters);
    }

    // Moves to a part of the script, from 0 to 1.
    function internalSeek(progress) {
        var length = Math.max(promptHeight-screenHeight, 0);
        setCurrPosStill(-length*(flipV ? 1-progress : progress));
        started = true;
        // It stops by itself at the end. Going back from there continues.
        if (play && velocity === 0 && progress < 1) {
            x = 2;
            updateVelocity();
        }
        resumeAnimation();
        sendStatus(false);
        if (timeoutStatus)
            window.clearTimeout(timeoutStatus);
    }

    // Tells the editor how it's going, for its controls.
    function sendStatus(active) {
        var length = promptHeight-screenHeight,
            position = getCurrPos(),
            progress = length > 0 ? -position/length : 0,
            playing = play && velocity !== 0;
        if (flipV)
            progress = 1-progress;
        editor.postMessage( { 'status': {
            progress: Math.min(Math.max(progress, 0), 1),
            playing: playing,
            timeLeft: !following && velocity > 0 ? getRemainingTime(getDestination(position), position) : null,
            active: active
        } }, getDomain() );
    }

    var idleTimer = null;

    // Hides the cursor, and lets the editor hide its controls, when the mouse isn't used.
    window.addEventListener("pointermove", onActivity);
    window.addEventListener("pointerdown", onActivity);
    function onActivity() {
        document.body.classList.remove("idle");
        clearTimeout(idleTimer);
        idleTimer = setTimeout(function() {
            document.body.classList.add("idle");
        }, 3000);
        if (timer)
            sendStatus(true);
    }

    // Phones and laptops would turn off the screen, since nobody touches them while reading.
    function keepScreenOn() {
        if (navigator.wakeLock && document.visibilityState === "visible")
            navigator.wakeLock.request("screen").catch(function() {});
    }
    // The browser lets go of it whenever the page is hidden.
    document.addEventListener("visibilitychange", keepScreenOn);

    document.onkeydown = function( event ) {
        var key;
        // keyCode is announced to be deprecated but not all browsers support key as of 2016.
        if (event.key === undefined)
            event.key = event.keyCode;
        if (debug) console.log("Key: "+event.key) && false;
        switch ( event.key ) {
            case "s":
            case "S":
            case "ArrowDown":
            case 40: // Down
            case 68: // S
                increaseVelocity();
                break;
            case "w":
            case "W":
            case "ArrowUp":
            case 38: // Up
            case 87: // W
                decreaseVelocity();
                break;
            case "d":
            case "D":
            case "ArrowRight":
            case 83: // S
            case 39: // Right
                increaseFontSize();
                break;
            case "a":
            case "A":
            case "ArrowLeft":
            case 37: // Left
            case 65: // A
                decreaseFontSize();
                break;
            case " ":           
            case 32: // Spacebar
                // Holding it down isn't pressing it many times.
                if (!event.repeat)
                    toggleAnimation();
                break;
            case ".":
            case 110: // Numpad dot
            case 190: // Dot
                syncPrompters();
                break;
            case "Escape":
            case 27: // ESC
                closeInstance();
                break;
            case 121:
            case "F10":
            case 123:
            case "F12":
                if (!inIframe())
                    toggleDebug();
                break;
            case 8:
            case "Backspace":
            case "backspace":
                resetTimer();
                break;
            case 36:
            case "Home":
                editor.postMessage( {'request':command.previousAnchor}, getDomain() );
                break;
            case 35:
            case "End":
                editor.postMessage( {'request':command.nextAnchor}, getDomain() );
                break;
            case 34 :
            case "PageDown" :
                editor.postMessage( {'request':command.fastForward}, getDomain() );
                break;
            case 33 :
            case "PageUp" :
                editor.postMessage( {'request':command.rewind}, getDomain() );
                break;
            default: // Move to anchor.
                // If key is not a string
                if(!isFunction(event.key.indexOf))
                    key = String.fromCharCode(event.key);
                else
                    key = event.key;
                //if ( key.indexOf("Key")===0 || key.indexOf("Digit")===0 )
                //      key = key.charAt(key.length-1);
                if ( !is_int(key) )
                    key = key.toLowerCase();
                if (debug) console.log(key);
                moveToAnchor( key );
        }
        // Prevent arrow and spacebar scroll bug.
        if ([" ","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].indexOf(event.key) > -1 && event.preventDefault)
            event.preventDefault();
    };

    function isFunction( possibleFunction ) {
        return typeof(possibleFunction)===typeof(Function)
    }

    function is_int(value){
        if (parseFloat(value) == parseInt(value) && !isNaN(value))
            return true;
        else
            return false;
    }

    // Initialize objects after DOM is loaded
    if (document.readyState === "interactive" || document.readyState === "complete")
        // Call init if the DOM (interactive) or document (complete) is ready.
        init();
    else
        // Set init as a listener for the DOMContentLoaded event.
        document.addEventListener("DOMContentLoaded", init);

}());

function inIframe() {
    try {
        return window.self !== window.top;
    } catch (e) {
        return true;
    }
}
