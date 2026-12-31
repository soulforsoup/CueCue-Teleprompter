// Carry fractional phase between render quanta if the device cannot open at 16 kHz.
class Capture extends AudioWorkletProcessor {
    constructor() {
        super();
        this.filtered = new Float32Array(128);
        this.buffer = new Float32Array(1600);
        this.used = this.phase = this.previous = this.credit = 0;
        this.port.onmessage = ({ data }) => {
            if (data.reset) {
                this.used = this.phase = 0;
                this.credit = data.credit;
                this.epoch = data.epoch;
            } else if (this.epoch === data.epoch) this.credit++;
        };
    }
    process(inputs) {
        let input = inputs[0][0];
        if (!input || !this.credit) return true;
        if (sampleRate >= 32000) {
            if (this.filtered.length !== input.length) this.filtered = new Float32Array(input.length);
            for (let j = 0; j < input.length; j++)
                this.filtered[j] = ((input[j - 1] ?? this.previous) + input[j] + (input[j + 1] ?? input[j])) / 3;
            input = this.filtered;
        }
        let t = this.phase;
        while (t < input.length - 1) {
            const i = Math.floor(t),
                a = i < 0 ? this.previous : input[i];
            this.buffer[this.used++] = a + (input[i + 1] - a) * (t - i);
            t += sampleRate / 16000;
            if (this.used === 1600) {
                this.port.postMessage({ samples: this.buffer, epoch: this.epoch }, [this.buffer.buffer]);
                this.buffer = new Float32Array(1600);
                this.used = 0;
                this.credit--;
            }
        }
        this.phase = t - input.length;
        this.previous = input[input.length - 1];
        return true;
    }
}
registerProcessor("cue-capture", Capture);
