// Stereo PCM16 from Windows, rendered on the audio thread at 48 kHz.
class ProcessAudioPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Int16Array(4800 * 2);
    this.write = 0;
    this.read = 0;
    this.playing = false;
    this.port.onmessage = ({data}) => {
      const samples = new Int16Array(data);
      for (const sample of samples) this.ring[this.write++ % this.ring.length] = sample;
      this.read = Math.max(this.read, this.write - this.ring.length);
    };
  }
  process(_, [output]) {
    const [left, right] = output;
    if (!right) return true;
    if (!this.playing && this.write - this.read >= 1920) this.playing = true;
    for (let n = 0; this.playing && n < left.length; n++) {
      if (this.read === this.write) { this.playing = false; break; }
      left[n] = this.ring[this.read++ % this.ring.length] / 32768;
      right[n] = this.ring[this.read++ % this.ring.length] / 32768;
    }
    return true;
  }
}
registerProcessor("process-audio", ProcessAudioPlayer);
