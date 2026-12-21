/** Below this RMS the signal is treated as room noise. */
const NOISE_FLOOR = 0.01;

/** Maps the RMS of speech at a normal distance (about 0.05 to 0.2) across most of 0 to 1. */
const GAIN = 5;

/** The RMS of a block of 8-bit time-domain samples centred on 128, from 0 to 1. */
export const rootMeanSquare = (samples: Uint8Array): number => {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = (samples[i]! - 128) / 128;
    sum += value * value;
  }
  return Math.sqrt(sum / samples.length);
};

/** An RMS as a level from 0 to 1, with room noise cut and speech spread across the range. */
export const levelFromRms = (rms: number): number =>
  Math.min(Math.max((rms - NOISE_FLOOR) * GAIN, 0), 1);

type AudioContextConstructor = new () => AudioContext;

const audioContextClass = (): AudioContextConstructor | undefined => {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: AudioContextConstructor })
      .webkitAudioContext
  );
};

/**
 * The live level of a `MediaStream`'s audio, from 0 to 1, read when asked: a microphone, or a
 * remote participant's track. Without Web Audio, or a stream with no audio, `read` is null.
 * `stop` tears the audio graph down and leaves the stream's tracks running.
 */
export class AudioLevel {
  private readonly context: AudioContext | undefined;
  private readonly source: MediaStreamAudioSourceNode | undefined;
  private readonly analyser: AnalyserNode | undefined;
  private readonly samples: Uint8Array<ArrayBuffer> | undefined;

  constructor(stream: MediaStream | undefined) {
    const Context = audioContextClass();
    if (!stream || !Context || !stream.getAudioTracks().length) {
      return;
    }
    // A browser can refuse another context, or a track it may not read: the level is then
    // unknown, as without Web Audio, rather than an error thrown at whoever followed the call.
    let context: AudioContext | undefined;
    try {
      context = new Context();
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      // About 43 ms at 48 kHz: a few pitch periods of a voice, so the level holds steady on a
      // vowel instead of jittering with each period, as a shorter window would.
      analyser.fftSize = 2048;
      source.connect(analyser);
      this.context = context;
      this.source = source;
      this.analyser = analyser;
      this.samples = new Uint8Array(analyser.fftSize);
    } catch {
      context?.close().catch(() => undefined);
      return;
    }
    // A context made outside a user gesture can start suspended.
    if (context.state === 'suspended')
      context.resume?.().catch(() => undefined);
  }

  /**
   * The level now, or null where it is unknown: without Web Audio, and while the context is not
   * running. A context made outside a gesture starts suspended, and iOS interrupts one on a call;
   * either hears nothing, and that is not silence. Each such read asks it to resume, which a
   * browser allows once the page has had a tap.
   */
  read(): number | null {
    if (!this.analyser || !this.samples || !this.context) return null;
    if (this.context.state !== 'running') {
      this.context.resume?.().catch(() => undefined);
      return null;
    }
    this.analyser.getByteTimeDomainData(this.samples);
    return levelFromRms(rootMeanSquare(this.samples));
  }

  stop(): void {
    this.source?.disconnect();
    this.analyser?.disconnect();
    if (this.context && this.context.state !== 'closed')
      this.context.close().catch(() => undefined);
  }
}
