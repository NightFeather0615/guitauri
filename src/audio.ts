/** A running capture from a microphone or an audio interface. */
export interface Capture {
  readonly sampleRate: number;
  /** Name of the input device, as the browser reports it. */
  readonly label: string;
  /**
   * The context the audio runs in. Sounds played through it share the clock
   * of the block times.
   */
  readonly context: AudioContext;
  /**
   * Time in seconds from a sound reaching the input to its block time, as
   * far as the browser knows it.
   */
  readonly inputLatency: number;
  stop(): Promise<void>;
}

/** Which of the device's channels is being listened to. */
export interface ChannelChoice {
  /** Index of the channel in use. */
  channel: number;
  /** Number of channels the device delivers. */
  channels: number;
}

/** What the capture worklet posts for each block. */
interface TimedBlock {
  block: Float32Array;
  time: number;
}

/** Receives the captured audio. */
export interface BlockSink {
  /** Number of samples per block. */
  hopSize: number;
  /**
   * Receives a block and the time on the context's clock at which its first
   * sample came in.
   */
  onBlock(block: Float32Array, time: number): void;
  /** Called when the channel in use changes; the loudest one is chosen. */
  onChannel?(choice: ChannelChoice): void;
}

/** Sample rate asked of the browser, whatever the device runs at. */
const PREFERRED_RATE = 48000;

function createContext(): AudioContext {
  try {
    return new AudioContext({
      latencyHint: "interactive",
      sampleRate: PREFERRED_RATE,
    });
  } catch {
    // Some browsers only run at the rate of the output device.
    return new AudioContext({ latencyHint: "interactive" });
  }
}

/** Lists audio inputs; labels are empty until microphone access is granted. */
export async function listInputs(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === "audioinput");
}

/**
 * Starts capturing mono audio.
 *
 * `setup` is called once with the sample rate of the capture and returns
 * where the audio goes, and in which block size.
 *
 * Two channels are asked for, so that an audio interface delivers its
 * inputs apart and the one with the instrument can be picked. Otherwise the
 * browser may mix an empty or noisy input into the signal.
 *
 * The browser's voice processing is switched off. Echo cancellation, noise
 * suppression and automatic gain are built for speech and wreck the attack
 * and sustain of an instrument.
 */
export async function startCapture(
  deviceId: string,
  setup: (sampleRate: number) => BlockSink,
): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: deviceId === "" ? undefined : { exact: deviceId },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 2 },
    },
  });
  const context = createContext();
  const sink = setup(context.sampleRate);
  await context.audioWorklet.addModule(
    `${import.meta.env.BASE_URL}capture-worklet.js`,
  );
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "capture", {
    processorOptions: { hopSize: sink.hopSize },
  });
  node.port.onmessage = (event: MessageEvent<TimedBlock | ChannelChoice>) => {
    if ("block" in event.data) {
      sink.onBlock(event.data.block, event.data.time);
    } else {
      sink.onChannel?.(event.data);
    }
  };
  // A silent path to the output keeps the graph running in every browser.
  const mute = context.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(context.destination);
  await context.resume();

  const track = stream.getAudioTracks()[0];
  return {
    sampleRate: context.sampleRate,
    label: track?.label ?? "",
    context,
    // Not every browser reports it, and the type declarations leave it out.
    inputLatency:
      (track?.getSettings() as { latency?: number } | undefined)?.latency ?? 0,
    async stop() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      for (const track of stream.getTracks()) {
        track.stop();
      }
      await context.close();
    },
  };
}

/** Encodes mono audio blocks as a 16-bit PCM WAV file. */
export function encodeWav(blocks: Float32Array[], sampleRate: number): Blob {
  const samples = blocks.reduce((sum, block) => sum + block.length, 0);
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  let offset = 44;
  for (const block of blocks) {
    for (let i = 0; i < block.length; i++) {
      const clamped = Math.max(-1, Math.min(1, block[i]));
      view.setInt16(offset, Math.round(clamped * 32767), true);
      offset += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}
