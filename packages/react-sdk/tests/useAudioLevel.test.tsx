import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAudioLevel } from '../src/voice.js';
import { render } from './render.js';

// Ported from stream-chat-react's useAudioLevel tests. The level's arithmetic is the core's
// (`rootMeanSquare`, `levelFromRms`, tested there); these follow the audio graph the hook opens.

let samples = new Uint8Array(0);

class AnalyserFake {
  fftSize = 0;
  connect = vi.fn();
  disconnect = vi.fn();
  getByteTimeDomainData = vi.fn((out: Uint8Array) =>
    out.set(samples.subarray(0, out.length)),
  );
}

class AudioContextFake {
  static instances: AudioContextFake[] = [];
  state = 'running';
  analyser = new AnalyserFake();
  source = { connect: vi.fn(), disconnect: vi.fn() };
  createAnalyser = vi.fn(() => this.analyser);
  createMediaStreamSource = vi.fn(() => this.source);
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });
  constructor() {
    AudioContextFake.instances.push(this);
  }
}

const stream = (audioTracks = 1) =>
  ({
    getAudioTracks: () => Array.from({ length: audioTracks }, () => ({})),
  }) as unknown as MediaStream;

/** Renders the hook for `initial`, and lets the test read its getter and change its stream. */
const hooked = (initial: MediaStream | null) => {
  const reads: Array<() => number | null> = [];
  const Reader = ({ source }: { source: MediaStream | null }) => {
    reads.push(useAudioLevel(source));
    return null;
  };
  const view = render(<Reader source={initial} />);
  return {
    read: () => reads.at(-1)!(),
    reads,
    restream: (next: MediaStream | null) =>
      view.rerender(<Reader source={next} />),
    unmount: view.unmount,
  };
};

describe('useAudioLevel', () => {
  beforeEach(() => {
    AudioContextFake.instances = [];
    samples = new Uint8Array(2048).fill(128);
    vi.stubGlobal('AudioContext', AudioContextFake);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads no level, and opens no audio graph, without a stream or for one with no audio', () => {
    expect(hooked(null).read()).toBeNull();
    expect(hooked(stream(0)).read()).toBeNull();
    expect(AudioContextFake.instances).toHaveLength(0);
  });

  it("reads the stream's level each time it is asked", () => {
    const { read } = hooked(stream());
    const [context] = AudioContextFake.instances;
    expect(context!.source.connect).toHaveBeenCalledWith(context!.analyser);
    expect(read()).toBe(0);

    samples = new Uint8Array(2048).map((_, at) => (at % 2 ? 192 : 64));

    expect(read()).toBe(1);
    expect(context!.analyser.getByteTimeDomainData).toHaveBeenCalledTimes(2);
  });

  it('measures over about 43 ms, a few pitch periods of a voice', () => {
    hooked(stream());

    expect(AudioContextFake.instances[0]!.analyser.fftSize).toBe(2048);
  });

  it('keeps the same getter across renders', () => {
    const source = stream();
    const { reads, restream } = hooked(source);

    restream(source);

    expect(reads).toHaveLength(2);
    expect(reads[1]).toBe(reads[0]);
  });

  it('closes the audio graph when the stream changes and on unmount', () => {
    const { restream, unmount } = hooked(stream());
    const [first] = AudioContextFake.instances;

    restream(stream());
    expect(first!.close).toHaveBeenCalled();
    expect(first!.source.disconnect).toHaveBeenCalled();
    expect(first!.analyser.disconnect).toHaveBeenCalled();

    const second = AudioContextFake.instances[1];
    unmount();
    expect(second!.close).toHaveBeenCalled();
  });
});
