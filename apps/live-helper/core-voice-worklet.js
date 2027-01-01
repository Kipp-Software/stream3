class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(80000);
    this.offset = 0;
  }
  process(inputs) {
    for (const value of inputs[0]?.[0] ?? []) {
      this.samples[this.offset++] = Math.round(
        Math.max(-1, Math.min(1, value)) * 32767,
      );
      if (this.offset === this.samples.length) {
        this.port.postMessage(this.samples.buffer, [this.samples.buffer]);
        this.samples = new Int16Array(80000);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("stream3-voice", VoiceCapture);
