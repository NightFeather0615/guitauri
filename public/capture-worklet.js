/**
 * Forwards audio input to the page as mono blocks of `hopSize` samples.
 *
 * Each block is posted as `{ block, time }`, where `time` is the time on the
 * clock of the audio context at which its first sample came in. Sounds that
 * are played through the same context can so be laid against what is heard.
 *
 * Of several channels, the loudest one is forwarded, not their mix. An audio
 * interface carries the guitar on one input and nothing, or something else,
 * on the other. Which channel is in use is posted as `{ channel, channels }`
 * whenever it changes.
 */
class CaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.hopSize = options.processorOptions.hopSize;
    this.buffer = new Float32Array(this.hopSize);
    this.filled = 0;
    this.startTime = 0;
    /** Running energy of each channel, over roughly the last 0.3 s. */
    this.energy = [];
    this.channel = 0;
    this.channels = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (input.length === 0) {
      return true;
    }
    for (let c = 0; c < input.length; c++) {
      let sum = 0;
      for (const sample of input[c]) {
        sum += sample * sample;
      }
      this.energy[c] = (this.energy[c] ?? 0) * 0.99 + sum;
    }
    // Change channel only for one that is 12 dB louder, so that two inputs
    // carrying the same signal do not take turns.
    let best = this.channel < input.length ? this.channel : 0;
    for (let c = 0; c < input.length; c++) {
      if (this.energy[c] > 16 * this.energy[best]) {
        best = c;
      }
    }
    if (best !== this.channel || input.length !== this.channels) {
      this.channel = best;
      this.channels = input.length;
      this.port.postMessage({ channel: best, channels: input.length });
    }

    const samples = input[this.channel];
    for (let i = 0; i < samples.length; i++) {
      if (this.filled === 0) {
        // `currentTime` and `sampleRate` are globals of the worklet scope.
        this.startTime = currentTime + i / sampleRate;
      }
      this.buffer[this.filled++] = samples[i];
      if (this.filled === this.hopSize) {
        this.port.postMessage({ block: this.buffer, time: this.startTime }, [this.buffer.buffer]);
        this.buffer = new Float32Array(this.hopSize);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("capture", CaptureProcessor);
