// Turns the recognizer's uneven updates, a word or two every half second or so, into
// one continuous scroll. Distances are pixels from the start of the script, and times
// are seconds. It has no access to the page, so that it can be tested by itself.
"use strict";

class VoiceMotion {
    constructor(place, now) {
        this.place = this.target = place;
        this.speed = this.pace = 0;
        this.heardAt = this.steppedAt = now;
        this.history = [];
        this.returning = false;
    }

    // A word was recognized here. The reading pace comes from the last few seconds.
    hear(target, now, confident = true) {
        const last = this.history[this.history.length - 1];
        // A pause, a skipped part or going back says nothing about the pace.
        if (last && (now - last.now > 2.5 || target < last.target || target - last.target > VoiceMotion.SKIP * this.line))
            this.history = [];
        this.history.push({ target, now });
        while (now - this.history[0].now > 5)
            this.history.shift();
        const first = this.history[0], time = now - first.now;
        this.pace = time > 0.9 ? (target - first.target) / time : this.history.length > 1 ? this.pace : 0;
        // Repeating an earlier part, rather than having scrolled a bit too far.
        if (target >= this.place)
            this.returning = false;
        else if (target < this.place - 1.5 * this.line)
            this.returning = true;
        // Follow a fast, well-supported phrase more closely than a tentative match.
        this.smooth = confident ? Math.max(0.32, 0.55 - 0.16 * this.pace / this.line) : VoiceMotion.SMOOTH;
        this.lead = confident ? 0.8 : 0.25;
        this.target = target;
        this.heardAt = now;
    }

    // Keeps going at the reader's pace until the next update, easing to a stop when
    // there isn't one. It never gets further ahead than most of a line.
    goal(now) {
        const ahead = this.pace * VoiceMotion.COAST * (1 - Math.exp(-(now - this.heardAt) / VoiceMotion.COAST));
        return this.target + Math.min(ahead, (this.lead ?? 0.8) * this.line);
    }

    // A critically damped spring: the speed changes gradually and it doesn't overshoot.
    step(now) {
        // Browsers stop drawing hidden pages.
        const time = Math.min(Math.max(now - this.steppedAt, 0), 0.1),
            goal = this.goal(now),
            rate = 2 / (this.smooth || VoiceMotion.SMOOTH);
        this.steppedAt = now;
        let gap = goal - this.place;
        // Having coasted a bit too far, wait for the reader instead of going back.
        if (gap < 0 && !this.returning)
            gap = 0;
        const decay = Math.exp(-rate * time),
            change = (this.speed - rate * gap) * time;
        const before = this.place;
        this.place += gap - (gap - change) * decay;
        this.speed = (this.speed - rate * change) * decay;
        if (gap === 0 && this.place < before) {
            this.place = before;
            this.speed = 0;
        }
        return this.place;
    }

    settled(now) {
        return now - this.heardAt > 4 * VoiceMotion.COAST && Math.abs(this.speed) < 0.5;
    }
}
VoiceMotion.prototype.line = 60; // Height of a line, set by the prompter.
VoiceMotion.SKIP = 3; // Lines
VoiceMotion.COAST = 0.9; // Seconds
VoiceMotion.SMOOTH = 0.7; // Seconds
