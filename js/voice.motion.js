// Turns the recognizer's uneven updates, a word or two every half second or so, into
// one continuous scroll. Distances are pixels from the start of the script, and times
// are seconds. It has no access to the page, so that it can be tested by itself.
"use strict";

class VoiceMotion {
    constructor(place, now) {
        this.place = this.target = place;
        this.speed = this.pace = 0;
        this.confident = true;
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
        if (!time) this.pace = 0;
        else if (time > 0.65) {
            const measured = Math.min((target - first.target) / time, VoiceMotion.MAX_SPEED * this.line);
            this.pace += (measured - this.pace) * (this.pace ? 0.35 : 1);
        }
        // Repeating an earlier part, rather than having scrolled a bit too far.
        if (target >= this.place)
            this.returning = false;
        else if (target < this.place - 1.5 * this.line)
            this.returning = true;
        // Follow a fast, well-supported phrase more closely than a tentative match.
        this.confident = confident;
        this.lead = confident ? 0.5 : 0.25;
        this.target = target;
        this.heardAt = now;
    }

    // Keeps going at the reader's pace until the next update, easing to a stop when
    // there isn't one. It never gets further ahead than half a line.
    goal(now) {
        const ahead = this.pace * VoiceMotion.COAST * (1 - Math.exp(-(now - this.heardAt) / VoiceMotion.COAST));
        return this.target + Math.min(ahead, (this.lead ?? 0.5) * this.line);
    }

    // Approach a moving reading line. Limit acceleration as well as speed:
    // a batch of words must not produce a burst of motion on the next frame.
    step(now) {
        const dt = Math.min(Math.max(now - this.steppedAt, 0), 0.05);
        this.steppedAt = now;
        const gap = this.goal(now) - this.place;
        const max = VoiceMotion.MAX_SPEED * this.line;
        const acceleration = this.line * (this.confident ? 5 : 3.5);
        const rate = this.confident ? 1.9 : 1.6;
        const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
        // Brake before reaching the target. A small overrun should coast to
        // rest, never reverse to chase a revised recognition result.
        const braking = Math.sqrt(2 * acceleration * Math.abs(gap));
        // Carry the measured reading speed between recognizer updates. Let
        // that contribution fade in silence instead of starting over per word.
        const cruise = 0.8 * this.pace * Math.exp(-(now - this.heardAt) / VoiceMotion.COAST);
        let desired = clamp(gap * rate + cruise, Math.min(max, braking));
        if (!this.returning) desired = Math.max(0, desired);
        const before = this.speed;
        const change = (desired - before) * (1 - Math.exp(-dt / 0.16));
        this.speed += clamp(change, acceleration * dt);
        this.place += (before + this.speed) * 0.5 * dt;
        return this.place;
    }

    settled(now) {
        return now - this.heardAt > 4 * VoiceMotion.COAST && Math.abs(this.speed) < 0.5;
    }
}
VoiceMotion.prototype.line = 60; // Height of a line, set by the prompter.
VoiceMotion.SKIP = 3; // Lines
VoiceMotion.COAST = 0.9; // Seconds
VoiceMotion.MAX_SPEED = 2.4; // Lines per second
