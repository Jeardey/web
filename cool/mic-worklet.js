// The capture context runs at 24 kHz; frames are sent as 100 ms mono PCM.
class LiveVoiceMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.reset();
  }

  reset() {
    this.buffer = new ArrayBuffer(4800);
    this.frame = new DataView(this.buffer);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      const clamped = Math.max(-1, Math.min(1, sample));
      this.frame.setInt16(this.offset, clamped * (clamped < 0 ? 32768 : 32767), true);
      this.offset += 2;
      if (this.offset === this.buffer.byteLength) {
        this.port.postMessage(this.buffer, [this.buffer]);
        this.reset();
      }
    }
    return true;
  }
}
registerProcessor('livevoice-mic', LiveVoiceMic);
