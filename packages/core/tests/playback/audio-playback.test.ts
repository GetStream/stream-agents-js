// Ported from stream-video-js@beec92140
// packages/client/src/helpers/__tests__/DynascaleManager.test.ts: its audio tests. What differs:
// - the playback makes each participant's element; `createAudioElement` hands it the test's, set
//   up as stream-video-js's tests set up theirs;
// - `bindAudioElement` plus the participant's `audioStream` is `attach(stream, sessionId)`, and
//   the binding's cleanup is the function `attach` returns; a new stream for the same participant
//   is another `attach`, and a track published again is `republished(sessionId)`;
// - `call.speaker.select` is `setOutputDevice`, `call.resumeAudio` is `resume`,
//   `call.state.mediaInterrupted` is `state.isInterrupted`, the call settings are what
//   `callSettings` returns, and `onMicrophoneReleased` is `microphoneReleased`;
// - the mocks of `isSafari`, `isIOS` and `isWebKit` are the page's user agent;
// - volume, screen-share audio and video are left out, as the playback has none of them.
import {
  FakeMediaStream,
  FakeMediaStreamTrack,
  USER_AGENTS,
  setUserAgent,
} from './dom.js';

import { BrowserAudioPlayback } from '../../src/call/playback/audio-playback.js';
import { sharedAudioContext } from '../../src/call/playback/shared-audio-context.js';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from './vitest.js';

/** stream-video-js's `webrtc.mocks` `AudioContext`, which its DynascaleManager tests run on. */
const AudioContextMock = vi.fn(function () {
  return {
    state: 'suspended',
    sinkId: '',
    destination: {},
    createMediaStreamSource: vi.fn(() => ({
      connect: vi.fn((v: unknown) => v),
      disconnect: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      connect: vi.fn((v: unknown) => v),
      disconnect: vi.fn(),
      gain: { value: 1 },
    })),
    createConstantSource: vi.fn(() => ({
      offset: { value: 0 },
      connect: vi.fn((v: unknown) => v),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    close: vi.fn(async function (this: { state: string }) {
      this.state = 'closed';
    }),
    resume: vi.fn(async function (this: { state: string }) {
      this.state = 'running';
    }),
    setSinkId: vi.fn(async function (this: { sinkId: string }, id: string) {
      this.sinkId = id;
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
});
Object.defineProperty(globalThis, 'AudioContext', {
  configurable: true,
  writable: true,
  value: AudioContextMock,
});

type Settings = { extra_opts?: unknown } | undefined;

describe('BrowserAudioPlayback', () => {
  let playback: BrowserAudioPlayback;
  let settings: Settings;
  let settingsListeners: Set<() => void>;
  let elements: HTMLAudioElement[];

  const setSettings = (next: Settings) => {
    settings = next;
    for (const listener of [...settingsListeners]) listener();
  };

  beforeEach(() => {
    setUserAgent(USER_AGENTS.chrome);
    settings = undefined;
    settingsListeners = new Set();
    elements = [];
    playback = new BrowserAudioPlayback(
      {
        trace: vi.fn(),
        callSettings: () => settings,
        watchCallSettings: (listener) => {
          settingsListeners.add(listener);
          return () => settingsListeners.delete(listener);
        },
      },
      {
        createAudioElement: () =>
          elements.shift() ?? document.createElement('audio'),
      },
    );
  });

  afterEach(async () => {
    await playback.dispose();
    setUserAgent(USER_AGENTS.chrome);
  });

  const tracker = () => playback['blockedAudioTracker'];
  const isBlocked = () => playback.state.getLatestValue().isBlocked;
  const blockedSessionIds = () => tracker().blocked.getLatestValue().sessionIds;

  /** The element the next participant attached plays through. */
  const nextElement = (props: PropertyDescriptorMap = {}) => {
    const audioElement = document.createElement('audio');
    // circumvent happy-dom's MediaStream validation
    Object.defineProperties(audioElement, {
      srcObject: { writable: true, value: undefined },
      ...props,
    });
    elements.push(audioElement);
    return audioElement;
  };

  /** A stream with one audio track, `trackId`, or none. */
  const newStream = (trackId?: string) =>
    new FakeMediaStream(
      trackId ? [new FakeMediaStreamTrack('audio', trackId)] : [],
    ) as unknown as MediaStream;

  describe('element binding', () => {
    it('audio: should bind audio element', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement();
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      audioElement.setSinkId = vi.fn().mockResolvedValue({});

      const mediaStream = newStream();
      const cleanup = playback.attach(mediaStream, 'session-id');
      expect(audioElement.autoplay).toBe(true);

      vi.runAllTimers();

      expect(play).toHaveBeenCalled();
      expect(audioElement.srcObject).toBe(mediaStream);
      expect(audioElement.setSinkId).not.toHaveBeenCalled();

      await playback.setOutputDevice('different-device-id');
      expect(audioElement.setSinkId).toHaveBeenCalledWith(
        'different-device-id',
      );
      expect(playback.state.getLatestValue().outputDeviceId).toBe(
        'different-device-id',
      );

      cleanup();
    });

    it('audio: reloads the element of a remote track that is not played out', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement({ paused: { value: false } });
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      const mediaStream = newStream('track-1');
      const cleanup = playback.attach(mediaStream, 'session-id');
      vi.runAllTimers();
      expect(play).toHaveBeenCalledTimes(1);

      playback.recoverStalled(['other-track'], true);
      await vi.advanceTimersByTimeAsync(0);
      expect(play).toHaveBeenCalledTimes(1);

      expect(playback.hasPlaying()).toBe(true);

      Object.defineProperty(document, 'hidden', {
        value: true,
        configurable: true,
      });
      try {
        playback.recoverStalled(['track-1'], true);
        await vi.advanceTimersByTimeAsync(0);
        expect(play).toHaveBeenCalledTimes(1);
      } finally {
        Reflect.deleteProperty(document, 'hidden');
      }

      playback.recoverStalled(['track-1'], true);
      await vi.advanceTimersByTimeAsync(0);
      // detached until Chromium closed its idle output stream
      expect(audioElement.srcObject).toBeNull();
      expect(play).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(6000);
      expect(play).toHaveBeenCalledTimes(2);
      expect(audioElement.srcObject).toBe(mediaStream);

      cleanup();
      expect(playback.hasPlaying()).toBe(false);
    });

    /** binds a playing audio element to a participant with one track */
    const bindPlayingAudio = (sessionId: string, trackId: string) => {
      const element = nextElement({ paused: { value: false } });
      const play = vi.spyOn(element, 'play').mockResolvedValue();
      const stream = newStream(trackId);
      const cleanup = playback.attach(stream, sessionId);
      return { element, play, stream, cleanup };
    };

    it('audio: reloads only the stalled element while other tracks still play', async () => {
      vi.useFakeTimers();
      const a = bindPlayingAudio('session-a', 'track-a');
      const b = bindPlayingAudio('session-b', 'track-b');
      vi.runAllTimers();

      // track-b still plays, so the output works: only track-a is reloaded
      playback.recoverStalled(['track-a'], false);
      await vi.advanceTimersByTimeAsync(0);
      expect(a.element.srcObject).toBe(a.stream);
      expect(a.play).toHaveBeenCalledTimes(2);
      expect(b.element.srcObject).toBe(b.stream);
      expect(b.play).toHaveBeenCalledTimes(1);

      a.cleanup();
      b.cleanup();
    });

    it('audio: detaches every remote audio element when no track plays', async () => {
      vi.useFakeTimers();
      const a = bindPlayingAudio('session-a', 'track-a');
      const b = bindPlayingAudio('session-b', 'track-b');
      vi.runAllTimers();

      // nothing plays, so the shared output is dead: both get detached, even
      // though only track-a is reported (track-b's sender may be muted)
      playback.recoverStalled(['track-a'], true);
      await vi.advanceTimersByTimeAsync(0);
      expect(a.element.srcObject).toBeNull();
      expect(b.element.srcObject).toBeNull();

      await vi.advanceTimersByTimeAsync(6000);
      expect(a.element.srcObject).toBe(a.stream);
      expect(b.element.srcObject).toBe(b.stream);
      expect(a.play).toHaveBeenCalledTimes(2);
      expect(b.play).toHaveBeenCalledTimes(2);

      a.cleanup();
      b.cleanup();
    });

    it('audio: releases the output even for an element in its own reload backoff', async () => {
      vi.useFakeTimers();
      const a = bindPlayingAudio('session-a', 'track-a');
      const b = bindPlayingAudio('session-b', 'track-b');
      vi.runAllTimers();

      // a quick reload of track-a puts its element in backoff
      playback.recoverStalled(['track-a'], false);
      await vi.advanceTimersByTimeAsync(0);
      expect(a.play).toHaveBeenCalledTimes(2);

      // then the whole output dies: track-a's element is detached anyway
      playback.recoverStalled(['track-a', 'track-b'], true);
      await vi.advanceTimersByTimeAsync(0);
      expect(a.element.srcObject).toBeNull();
      expect(b.element.srcObject).toBeNull();

      await vi.advanceTimersByTimeAsync(6000);
      expect(a.element.srcObject).toBe(a.stream);
      expect(b.element.srcObject).toBe(b.stream);

      a.cleanup();
      b.cleanup();
    });

    it('audio: keeps sources bound during an output release', async () => {
      vi.useFakeTimers();
      const a = bindPlayingAudio('session-a', 'track-a');
      const b = bindPlayingAudio('session-b', 'track-b');
      vi.runAllTimers();

      playback.recoverStalled(['track-a'], true);
      await vi.advanceTimersByTimeAsync(0);

      // a participant joins, track-a is replaced, and b's element is unbound:
      // the binding attaches the new sources right away
      const c = bindPlayingAudio('session-c', 'track-c');
      const replacement = newStream();
      const cleanupA = playback.attach(replacement, 'session-a');
      b.cleanup();
      await vi.advanceTimersByTimeAsync(0);
      expect(c.element.srcObject).toBe(c.stream);
      expect(c.play).toHaveBeenCalledTimes(1);
      expect(a.element.srcObject).toBe(replacement);

      // the end of the release doesn't bring the old sources back
      await vi.advanceTimersByTimeAsync(6000);
      expect(a.element.srcObject).toBe(replacement);
      expect(b.element.srcObject).toBeNull();
      expect(b.play).toHaveBeenCalledTimes(1);
      expect(c.play).toHaveBeenCalledTimes(1);

      // the replaced stream's cleanup no longer unbinds the element
      a.cleanup();
      expect(a.element.isConnected).toBe(true);
      cleanupA();
      c.cleanup();
    });

    it('audio: waits 10 s between two output releases', async () => {
      vi.useFakeTimers();
      const a = bindPlayingAudio('session-a', 'track-a');
      vi.runAllTimers();
      const releaseOutput = async () => {
        playback.recoverStalled(['track-a'], true);
        await vi.advanceTimersByTimeAsync(0);
        const released = a.element.srcObject === null;
        await vi.advanceTimersByTimeAsync(6000);
        return released;
      };

      expect(await releaseOutput()).toBe(true); // t=0, next one from 10 s
      expect(await releaseOutput()).toBe(false); // t=6 s, too soon
      expect(await releaseOutput()).toBe(true); // t=12 s
      expect(await releaseOutput()).toBe(false); // t=18 s, too soon
      expect(await releaseOutput()).toBe(true); // t=24 s, keeps retrying

      a.cleanup();
    });

    it('audio: resets the sinkId to the default output when the speaker is deselected', async () => {
      vi.useFakeTimers();
      let sinkId = '';
      const audioElement = nextElement({ sinkId: { get: () => sinkId } });
      vi.spyOn(audioElement, 'play').mockResolvedValue();
      audioElement.setSinkId = vi.fn(async (id: string) => {
        sinkId = id;
      });

      const cleanup = playback.attach(newStream(), 'session-id');
      vi.runAllTimers();
      // already on the default output, nothing to reset
      expect(audioElement.setSinkId).not.toHaveBeenCalled();

      await playback.setOutputDevice('headset-id');
      expect(audioElement.setSinkId).toHaveBeenLastCalledWith('headset-id');

      // what an app picks when the chosen device disconnects
      await playback.setOutputDevice(undefined);
      expect(audioElement.setSinkId).toHaveBeenLastCalledWith('');
      expect(audioElement.setSinkId).toHaveBeenCalledTimes(2);

      cleanup();
    });

    it('audio: rejects picking an output device where the browser has no setSinkId', async () => {
      const setSinkId = Object.getOwnPropertyDescriptor(
        HTMLMediaElement.prototype,
        'setSinkId',
      )!;
      Reflect.deleteProperty(HTMLMediaElement.prototype, 'setSinkId');
      try {
        let error: unknown;
        await playback.setOutputDevice('headset-id').catch((e: unknown) => {
          error = e;
        });
        expect((error as Error).name).toBe('ConfigurationError');
        expect(playback.state.getLatestValue().outputDeviceId).toBeUndefined();
      } finally {
        Object.defineProperty(
          HTMLMediaElement.prototype,
          'setSinkId',
          setSinkId,
        );
      }
    });

    it('audio: tracks the blocked session and clears it once the element plays', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement();
      vi.spyOn(audioElement, 'play').mockRejectedValue(
        new DOMException('', 'NotAllowedError'),
      );
      const cleanup = playback.attach(newStream(), 'session-id');
      try {
        await vi.advanceTimersByTimeAsync(0); // flush the rejected play()

        expect(tracker().isBlocked(audioElement)).toBe(true);
        expect(blockedSessionIds()).toEqual(['session-id']);
        expect(isBlocked()).toBe(true);

        // Safari fires `playing` on an element whose play() was rejected
        Object.defineProperty(audioElement, 'paused', {
          value: true,
          writable: true,
        });
        audioElement.dispatchEvent(new Event('playing'));
        expect(tracker().isBlocked(audioElement)).toBe(true);

        // @ts-expect-error read-only property
        audioElement.paused = false;
        audioElement.dispatchEvent(new Event('playing'));

        expect(tracker().isBlocked(audioElement)).toBe(false);
        expect(blockedSessionIds()).toEqual([]);
        expect(isBlocked()).toBe(false);
      } finally {
        cleanup();
      }
    });

    it('audio: retries playback of a paused element when the track is republished', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement();
      const play = vi
        .spyOn(audioElement, 'play')
        .mockRejectedValue(new DOMException('', 'NotAllowedError'));
      const cleanup = playback.attach(newStream(), 'session-id');
      try {
        await vi.advanceTimersByTimeAsync(0);
        expect(play).toHaveBeenCalledTimes(1);
        expect(tracker().isBlocked(audioElement)).toBe(true);

        play.mockResolvedValue();
        playback.republished('session-id');
        await vi.advanceTimersByTimeAsync(0);
        expect(play).toHaveBeenCalledTimes(2);
      } finally {
        cleanup();
      }
    });

    it('audio: does not retry playback of a playing element when the track is republished', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement({ paused: { value: false } });
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      const cleanup = playback.attach(newStream(), 'session-id');
      try {
        await vi.advanceTimersByTimeAsync(0);
        expect(play).toHaveBeenCalledTimes(1);

        playback.republished('session-id');
        await vi.advanceTimersByTimeAsync(0);
        expect(play).toHaveBeenCalledTimes(1);
      } finally {
        cleanup();
      }
    });

    it('audio: Safari should use AudioContext for audio playback', () => {
      setUserAgent(USER_AGENTS.macSafari);
      playback.setUseWebAudio(true);

      vi.useFakeTimers();
      const audioElement = nextElement();
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      audioElement.setSinkId = vi.fn().mockResolvedValue({});

      const mediaStream = newStream();
      const cleanup = playback.attach(mediaStream, 'session-id');
      expect(audioElement.autoplay).toBe(true);

      vi.runOnlyPendingTimers();

      expect(play).not.toHaveBeenCalled();
      expect(audioElement.srcObject).toBe(mediaStream);
      expect(audioElement.setSinkId).not.toHaveBeenCalled();
      expect(audioElement.muted).toBe(true);

      const audioContext = playback['audioContextLease']
        ?.context as unknown as {
        resume: Mock;
        state: string;
        destination: unknown;
        createMediaStreamSource: Mock;
        createGain: Mock;
      };
      expect(audioContext).toBeDefined();
      expect(audioContext.resume).toHaveBeenCalled();
      expect(audioContext.state).toBe('running');
      expect(audioContext.createMediaStreamSource).toHaveBeenCalledWith(
        mediaStream,
      );
      expect(audioContext.createGain).toHaveBeenCalled();

      const sourceNode = audioContext.createMediaStreamSource.mock.results[0]!
        .value as { connect: Mock };
      const gainNode = audioContext.createGain.mock.results[0]!.value as {
        connect: Mock;
      };

      expect(sourceNode.connect).toHaveBeenCalledWith(gainNode);
      expect(gainNode.connect).toHaveBeenCalledWith(audioContext.destination);

      cleanup();
    });

    it('audio: marks element blocked on NotAllowedError', async () => {
      vi.useFakeTimers();
      nextElement();
      vi.spyOn(elements[0]!, 'play').mockRejectedValue(
        new DOMException('', 'NotAllowedError'),
      );
      const cleanup = playback.attach(newStream(), 'session-id');

      vi.runAllTimers();
      await vi.advanceTimersByTimeAsync(0);

      expect(isBlocked()).toBe(true);

      cleanup();
    });

    it('audio: unmarks blocked element on cleanup', async () => {
      vi.useFakeTimers();
      nextElement();
      vi.spyOn(elements[0]!, 'play').mockRejectedValue(
        new DOMException('', 'NotAllowedError'),
      );
      const cleanup = playback.attach(newStream(), 'session-id');

      vi.runAllTimers();
      await vi.advanceTimersByTimeAsync(0);

      expect(isBlocked()).toBe(true);

      cleanup();

      expect(isBlocked()).toBe(false);
    });

    it('audio: unmarks blocked element and lets the element go when the playback is disposed', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement();
      vi.spyOn(audioElement, 'play').mockRejectedValue(
        new DOMException('', 'NotAllowedError'),
      );
      playback.attach(newStream(), 'session-id');

      vi.runAllTimers();
      await vi.advanceTimersByTimeAsync(0);
      expect(isBlocked()).toBe(true);
      expect(audioElement.isConnected).toBe(true);

      await playback.dispose();

      expect(audioElement.srcObject).toBeNull();
      expect(audioElement.isConnected).toBe(false);
      expect(isBlocked()).toBe(false);
    });

    it('audio: watchdog re-plays element after pause when useWebAudio is false', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement({
        paused: { writable: true, configurable: true, value: true },
        readyState: { writable: true, configurable: true, value: 4 },
      });
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      const cleanup = playback.attach(newStream(), 'session-id');
      vi.runAllTimers();

      const callsBeforePause = play.mock.calls.length;
      audioElement.dispatchEvent(new Event('pause'));
      await vi.advanceTimersByTimeAsync(0);

      expect(play.mock.calls.length).toBeGreaterThan(callsBeforePause);

      cleanup();
    });

    describe('audio: playback recovery', () => {
      const bindPausedAudioElement = (
        opts: { blockedByAutoplay?: boolean; sessionId?: string } = {},
      ) => {
        const sessionId = opts.sessionId ?? 'session-id';
        const audioElement = nextElement({
          paused: { writable: true, configurable: true, value: true },
          readyState: { writable: true, configurable: true, value: 4 },
        });
        const play = vi.spyOn(audioElement, 'play');
        if (opts.blockedByAutoplay) {
          play.mockRejectedValue(new DOMException('', 'NotAllowedError'));
        }
        const cleanup = playback.attach(newStream(), sessionId);
        vi.runAllTimers();
        return { audioElement, play, cleanup };
      };

      const setVisibility = (state: DocumentVisibilityState) => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => state,
        });
        Object.defineProperty(document, 'hidden', {
          configurable: true,
          get: () => state === 'hidden',
        });
        document.dispatchEvent(new Event('visibilitychange'));
      };

      afterEach(() => {
        // restore the prototype getters
        Reflect.deleteProperty(document, 'visibilityState');
        Reflect.deleteProperty(document, 'hidden');
      });

      it('marks the element as blocked once recovery gives up', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { audioElement, play, cleanup } = bindPausedAudioElement();
        play.mockRejectedValue(new Error('playback failed'));
        await vi.advanceTimersByTimeAsync(0);
        expect(tracker().isBlocked(audioElement)).toBe(false);

        audioElement.dispatchEvent(new Event('pause'));
        for (let i = 0; i < 20; i++) {
          await vi.advanceTimersByTimeAsync(6000);
        }

        expect(tracker().isBlocked(audioElement)).toBe(true);
        expect(blockedSessionIds()).toEqual(['session-id']);

        cleanup();
      });

      it('keeps retrying when the first re-armed attempt after a give-up fails', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { audioElement, play, cleanup } = bindPausedAudioElement();
        play.mockRejectedValue(new Error('playback failed'));
        await vi.advanceTimersByTimeAsync(0);
        audioElement.dispatchEvent(new Event('pause'));
        for (let i = 0; i < 20; i++) {
          await vi.advanceTimersByTimeAsync(6000);
        }
        expect(tracker().isBlocked(audioElement)).toBe(true);
        const callsBeforeRearm = play.mock.calls.length;

        play.mockRejectedValueOnce(new Error('still interrupted'));
        play.mockResolvedValue();
        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(6000);

        expect(play.mock.calls.length).toBe(callsBeforeRearm + 2);
        // the prompt stays up until audio actually plays
        expect(tracker().isBlocked(audioElement)).toBe(true);
        // @ts-expect-error simulate actual playback
        audioElement.paused = false;
        audioElement.dispatchEvent(new Event('playing'));
        expect(tracker().isBlocked(audioElement)).toBe(false);

        cleanup();
      });

      it('tries an autoplay-blocked element only once per re-arm', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { audioElement, play, cleanup } = bindPausedAudioElement({
          blockedByAutoplay: true,
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(tracker().isBlocked(audioElement)).toBe(true);
        const callsBeforeRearm = play.mock.calls.length;

        setVisibility('hidden');
        setVisibility('visible');
        for (let i = 0; i < 20; i++) {
          await vi.advanceTimersByTimeAsync(6000);
        }

        expect(play.mock.calls.length).toBe(callsBeforeRearm + 1);
        expect(tracker().isBlocked(audioElement)).toBe(true);

        cleanup();
      });

      /**
       * Runs `test` on iOS with a shared audio context driven by hand. The
       * silent element runs on it, so the playback watchdogs follow it.
       */
      const withSharedContext = async (
        test: (
          setContextState: (state: AudioContextState) => void,
          context: { suspend: Mock; resume: Mock; state: AudioContextState },
        ) => Promise<void>,
      ) => {
        vi.useFakeTimers();
        setVisibility('visible');
        setUserAgent(USER_AGENTS.iosSafari);
        const context = Object.assign(new EventTarget(), {
          state: 'running' as AudioContextState,
          currentTime: 0,
          resume: vi.fn(async () => {}),
          suspend: vi.fn(async () => {}),
          close: vi.fn(async () => {}),
          createOscillator: () => ({
            connect: (node: unknown) => node,
            start: vi.fn(),
            stop: vi.fn(),
            disconnect: vi.fn(),
          }),
          createGain: () => ({
            gain: { value: 1 },
            connect: (node: unknown) => node,
            disconnect: vi.fn(),
          }),
          createMediaStreamDestination: () => ({ stream: new MediaStream() }),
        });
        const { AudioContext } = globalThis;
        globalThis.AudioContext = vi.fn(function () {
          return context;
        }) as unknown as typeof AudioContext;
        const srcObject = Object.getOwnPropertyDescriptor(
          HTMLMediaElement.prototype,
          'srcObject',
        )!;
        Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
          configurable: true,
          get: () => null,
          set: () => {},
        });
        try {
          await test((state) => {
            context.state = state;
            context.dispatchEvent(new Event('statechange'));
          }, context);
        } finally {
          playback.releaseUnlock();
          setUserAgent(USER_AGENTS.chrome);
          globalThis.AudioContext = AudioContext;
          Object.defineProperty(
            HTMLMediaElement.prototype,
            'srcObject',
            srcObject,
          );
        }
      };

      /**
       * Binds an element WebKit reports as playing after an interruption.
       */
      const bindPlayingAudioElement = (sessionId?: string) => {
        const { audioElement, play, cleanup } = bindPausedAudioElement(
          sessionId ? { sessionId } : {},
        );
        play.mockResolvedValue();
        // @ts-expect-error simulate an element WebKit reports as playing
        audioElement.paused = false;
        const pause = vi
          .spyOn(audioElement, 'pause')
          .mockImplementation(() => {});
        return { audioElement, play, pause, cleanup };
      };

      it('restarts playback once an interruption ends after the page is visible again', async () => {
        await withSharedContext(async (setContextState) => {
          const { pause, cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();

          setContextState('interrupted');
          setVisibility('hidden');
          setVisibility('visible');
          await vi.advanceTimersByTimeAsync(1000);
          expect(pause).not.toHaveBeenCalled();

          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);
          expect(pause).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('reports the interruption in the call state until it ends', async () => {
        await withSharedContext(async (setContextState) => {
          const isInterrupted = () =>
            playback.state.getLatestValue().isInterrupted;
          playback.keepUnlocked();
          expect(isInterrupted()).toBe(false);

          setContextState('interrupted');
          expect(isInterrupted()).toBe(true);

          setContextState('running');
          expect(isInterrupted()).toBe(false);
          playback.releaseUnlock();
        });
      });

      it('stops reporting the interruption once playback is released', async () => {
        await withSharedContext(async (setContextState) => {
          playback.keepUnlocked();
          setContextState('interrupted');
          expect(playback.state.getLatestValue().isInterrupted).toBe(true);

          playback.releaseUnlock();
          expect(playback.state.getLatestValue().isInterrupted).toBe(false);
        });
      });

      it('reports a closed shared context to its state listeners', async () => {
        await withSharedContext(async (setContextState) => {
          const lease = sharedAudioContext.acquire()!;
          const listener = vi.fn();
          const unwatch = sharedAudioContext.watchState(listener);
          setContextState('interrupted');
          listener.mockClear();

          lease.release();
          expect(listener).toHaveBeenCalledWith('closed');
          unwatch();
        });
      });

      it('resumeAudio resumes an interrupted context once per tap', async () => {
        await withSharedContext(async (setContextState, context) => {
          playback.keepUnlocked();
          setContextState('interrupted');
          context.resume.mockClear();

          // the tap's gesture event resumes first, the click handler skips it
          document.dispatchEvent(new Event('click'));
          await playback.resume();
          expect(context.resume).toHaveBeenCalledTimes(1);

          await vi.advanceTimersByTimeAsync(1000);
          await playback.resume();
          expect(context.resume).toHaveBeenCalledTimes(2);
          playback.releaseUnlock();
        });
      });

      it('pauses every remote audio element before playing any of them', async () => {
        await withSharedContext(async (setContextState) => {
          const a = bindPlayingAudioElement('session-a');
          const b = bindPlayingAudioElement('session-b');
          playback.keepUnlocked();
          a.play.mockClear();
          b.play.mockClear();

          setContextState('interrupted');
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);

          expect(a.pause).toHaveBeenCalledTimes(1);
          expect(b.pause).toHaveBeenCalledTimes(1);
          const lastPause = Math.max(
            ...a.pause.mock.invocationCallOrder,
            ...b.pause.mock.invocationCallOrder,
          );
          const firstPlay = Math.min(
            ...a.play.mock.invocationCallOrder,
            ...b.play.mock.invocationCallOrder,
          );
          expect(lastPause).toBeLessThan(firstPlay);

          a.cleanup();
          b.cleanup();
        });
      });

      it('replaces a scheduled play with the restart', async () => {
        await withSharedContext(async (setContextState) => {
          const { play, cleanup } = bindPausedAudioElement();
          playback.keepUnlocked();
          play.mockResolvedValue();
          play.mockClear();

          setContextState('interrupted');
          setVisibility('hidden');
          setVisibility('visible');
          await vi.advanceTimersByTimeAsync(10);
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);

          expect(play).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('keeps a restart pending while the page is hidden', async () => {
        await withSharedContext(async (setContextState) => {
          const { pause, cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();

          setContextState('interrupted');
          setContextState('running');
          setVisibility('hidden');
          await vi.advanceTimersByTimeAsync(1100);
          expect(pause).not.toHaveBeenCalled();

          setVisibility('visible');
          await vi.advanceTimersByTimeAsync(1100);
          expect(pause).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('does not resume the silent element when a restart ends during a new interruption', async () => {
        await withSharedContext(async (setContextState) => {
          const { cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();
          const silent = document.querySelector<HTMLAudioElement>(
            'audio[data-stream-silent-audio]',
          )!;
          const silentPlay = vi.spyOn(silent, 'play').mockResolvedValue();

          setContextState('interrupted');
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);
          setContextState('interrupted');
          await vi.advanceTimersByTimeAsync(600);
          expect(silentPlay).not.toHaveBeenCalled();

          setContextState('running');
          await vi.advanceTimersByTimeAsync(1700);
          expect(silentPlay).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('reports an interruption that starts while the audio context restarts', async () => {
        await withSharedContext(async (setContextState, context) => {
          const { pause, cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();

          await vi.advanceTimersByTimeAsync(5000);
          expect(context.suspend).toHaveBeenCalledTimes(1);

          setContextState('interrupted');
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);
          expect(pause).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('restarts a frozen audio context once the page has been visible for a whole check', async () => {
        await withSharedContext(async (_, context) => {
          playback.keepUnlocked();
          setVisibility('hidden');
          await vi.advanceTimersByTimeAsync(10000);
          expect(context.suspend).not.toHaveBeenCalled();

          setVisibility('visible');
          await vi.advanceTimersByTimeAsync(5000);
          expect(context.suspend).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(5000);
          expect(context.suspend).toHaveBeenCalledTimes(1);
        });
      });

      it('stops re-arming once the playback unlock is released', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { play, cleanup } = bindPausedAudioElement();
        play.mockResolvedValue();
        playback.keepUnlocked();
        await vi.advanceTimersByTimeAsync(0);
        playback.releaseUnlock();
        const callsAfterRelease = play.mock.calls.length;

        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(1000);

        expect(play.mock.calls.length).toBe(callsAfterRelease);

        cleanup();
      });

      it('waits for a tap once recovery after a give-up is rejected by the autoplay policy', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { audioElement, play, cleanup } = bindPausedAudioElement();
        play.mockRejectedValue(new Error('playback failed'));
        await vi.advanceTimersByTimeAsync(0);
        audioElement.dispatchEvent(new Event('pause'));
        for (let i = 0; i < 20; i++) {
          await vi.advanceTimersByTimeAsync(6000);
        }

        play.mockRejectedValue(new DOMException('', 'NotAllowedError'));
        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        const callsAfterBlock = play.mock.calls.length;

        audioElement.dispatchEvent(new Event('pause'));
        for (let i = 0; i < 20; i++) {
          await vi.advanceTimersByTimeAsync(6000);
        }

        expect(play.mock.calls.length).toBe(callsAfterBlock);

        cleanup();
      });

      it('keeps a pending restart for the interruption end instead of running it on taps', async () => {
        await withSharedContext(async (setContextState) => {
          const { pause, cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();

          setContextState('interrupted');
          for (let i = 0; i < 3; i++) {
            document.dispatchEvent(new Event('click'));
            await vi.advanceTimersByTimeAsync(1000);
          }
          expect(pause).not.toHaveBeenCalled();

          setContextState('running');
          await vi.advanceTimersByTimeAsync(1100);
          expect(pause).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('plays the elements a restart paused when the unlock is released', async () => {
        await withSharedContext(async (setContextState) => {
          const { audioElement, play, pause, cleanup } =
            bindPlayingAudioElement();
          pause.mockImplementation(() => {
            // @ts-expect-error simulate the pause
            audioElement.paused = true;
          });
          playback.keepUnlocked();
          setContextState('interrupted');
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1050);
          expect(pause).toHaveBeenCalledTimes(1);
          play.mockClear();

          playback.releaseUnlock();

          expect(play).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('resumes the silent element after a restart was replaced and never ran', async () => {
        await withSharedContext(async (setContextState) => {
          const { cleanup } = bindPlayingAudioElement();
          playback.keepUnlocked();
          const silent = document.querySelector<HTMLAudioElement>(
            'audio[data-stream-silent-audio]',
          )!;
          const silentPlay = vi.spyOn(silent, 'play').mockResolvedValue();

          setContextState('interrupted');
          setContextState('running');
          await vi.advanceTimersByTimeAsync(1050);
          setContextState('interrupted');
          setContextState('running');
          setContextState('interrupted');
          await vi.advanceTimersByTimeAsync(1100);
          expect(silentPlay).not.toHaveBeenCalled();

          setVisibility('hidden');
          setVisibility('visible');
          await vi.advanceTimersByTimeAsync(1000);

          expect(silentPlay).toHaveBeenCalledTimes(1);

          cleanup();
        });
      });

      it('does not restart a frozen audio context outside WebKit', async () => {
        await withSharedContext(async (_, context) => {
          // stream-video-js mocks iOS without WebKit; a user agent can't, so this runs on Chrome
          setUserAgent(USER_AGENTS.chrome);
          playback.keepUnlocked();
          await vi.advanceTimersByTimeAsync(20000);
          expect(context.suspend).not.toHaveBeenCalled();
        });
      });

      it('does not restart a failing recovery on every tap', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        setUserAgent(USER_AGENTS.macSafari);
        try {
          const { audioElement, play, cleanup } = bindPausedAudioElement();
          playback.keepUnlocked();
          play.mockRejectedValue(new Error('playback failed'));
          await vi.advanceTimersByTimeAsync(0);
          audioElement.dispatchEvent(new Event('pause'));
          await vi.advanceTimersByTimeAsync(0);
          const callsBeforeTaps = play.mock.calls.length;

          for (let i = 0; i < 20; i++) {
            document.dispatchEvent(new Event('keydown'));
          }

          expect(play.mock.calls.length).toBe(callsBeforeTaps);

          cleanup();
        } finally {
          playback.releaseUnlock();
          setUserAgent(USER_AGENTS.chrome);
        }
      });

      it('re-plays a paused element when the page becomes visible again', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { play, cleanup } = bindPausedAudioElement();
        play.mockResolvedValue();
        await vi.advanceTimersByTimeAsync(0);

        setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(0);
        const callsWhileHidden = play.mock.calls.length;

        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(1000);

        expect(play.mock.calls.length).toBe(callsWhileHidden + 1);

        cleanup();
      });

      it('does not apply a queued source change after the element is unbound', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const audioElement = nextElement({
          paused: { writable: true, configurable: true, value: true },
          readyState: { writable: true, configurable: true, value: 4 },
        });
        const play = vi.spyOn(audioElement, 'play').mockResolvedValue();

        const cleanup = playback.attach(newStream(), 'session-id');
        cleanup();
        await vi.runAllTimersAsync();

        expect(audioElement.srcObject).toBeNull();
        expect(play).not.toHaveBeenCalled();

        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(play).not.toHaveBeenCalled();
      });

      it('stops re-arming after the element is unbound', async () => {
        vi.useFakeTimers();
        setVisibility('visible');
        const { play, cleanup } = bindPausedAudioElement();
        play.mockResolvedValue();
        await vi.advanceTimersByTimeAsync(0);
        cleanup();
        const callsAfterCleanup = play.mock.calls.length;

        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);

        expect(play.mock.calls.length).toBe(callsAfterCleanup);
      });
    });

    it('audio: no watchdog attached when useWebAudio is true', async () => {
      setUserAgent(USER_AGENTS.macSafari);
      playback.setUseWebAudio(true);

      vi.useFakeTimers();
      const audioElement = nextElement({
        paused: { writable: true, configurable: true, value: true },
        readyState: { writable: true, configurable: true, value: 4 },
      });
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();

      const cleanup = playback.attach(newStream(), 'session-id');
      vi.runOnlyPendingTimers();

      audioElement.dispatchEvent(new Event('pause'));
      await vi.advanceTimersByTimeAsync(0);

      expect(play).not.toHaveBeenCalled();

      cleanup();
    });

    it('audio: watchdog defers to BlockedAudioTracker when element is blocked', async () => {
      vi.useFakeTimers();
      const audioElement = nextElement({
        paused: { writable: true, configurable: true, value: true },
        readyState: { writable: true, configurable: true, value: 4 },
      });
      const play = vi
        .spyOn(audioElement, 'play')
        .mockRejectedValue(new DOMException('', 'NotAllowedError'));

      const cleanup = playback.attach(newStream(), 'session-id');
      vi.runAllTimers();
      await vi.advanceTimersByTimeAsync(0);

      expect(tracker().isBlocked(audioElement)).toBe(true);

      play.mockClear();
      audioElement.dispatchEvent(new Event('pause'));
      await vi.advanceTimersByTimeAsync(60_000);

      expect(play).not.toHaveBeenCalled();

      cleanup();
    });
  });

  describe('silent audio: mic release', () => {
    const restartSpy = () =>
      vi
        .spyOn(playback['silentAudioPlayer'], 'restart')
        .mockImplementation(() => {});

    it('restarts the silent element when the mic is let go of', () => {
      setUserAgent(USER_AGENTS.iosSafari);
      const restart = restartSpy();
      playback.microphoneReleased();
      expect(restart).toHaveBeenCalledTimes(1);
    });

    it('does not restart when the call settings turn silence off', () => {
      setUserAgent(USER_AGENTS.iosSafari);
      setSettings({ extra_opts: { audio: { play_silence: false } } });
      const restart = restartSpy();
      playback.microphoneReleased();
      expect(restart).not.toHaveBeenCalled();
    });

    it('does nothing outside iOS', () => {
      const restart = restartSpy();
      playback.microphoneReleased();
      expect(restart).not.toHaveBeenCalled();
    });
  });

  describe('audio settings from the call', () => {
    const setAudioSettings = (audio: object | undefined) => {
      setSettings({ extra_opts: { audio } });
    };
    const shouldUseWebAudio = () => playback['shouldUseWebAudio']();

    it('does not use Web Audio by default, not even on WebKit', () => {
      setUserAgent(USER_AGENTS.macWebView);
      setAudioSettings(undefined);
      expect(shouldUseWebAudio()).toBe(false);
    });

    it('uses Web Audio on WebKit when the call settings turn it on', () => {
      setUserAgent(USER_AGENTS.macWebView);
      setAudioSettings({ use_web_audio: true });
      expect(shouldUseWebAudio()).toBe(true);
    });

    it('does not use Web Audio on WebKit when the call settings turn it off', () => {
      setUserAgent(USER_AGENTS.macWebView);
      setAudioSettings({ use_web_audio: false });
      expect(shouldUseWebAudio()).toBe(false);
    });

    it('ignores use_web_audio outside WebKit', () => {
      setAudioSettings({ use_web_audio: true });
      expect(shouldUseWebAudio()).toBe(false);
    });

    it('keeps the first known use_web_audio value for the rest of the call', () => {
      setUserAgent(USER_AGENTS.macWebView);
      setSettings(undefined);
      expect(shouldUseWebAudio()).toBe(false);

      setAudioSettings({ use_web_audio: true });
      expect(shouldUseWebAudio()).toBe(true);

      setAudioSettings({ use_web_audio: false });
      expect(shouldUseWebAudio()).toBe(true);
    });

    it('lets setUseWebAudio override the call settings', () => {
      setUserAgent(USER_AGENTS.macWebView);
      setAudioSettings({ use_web_audio: true });
      playback.setUseWebAudio(false);
      expect(shouldUseWebAudio()).toBe(false);
    });

    it('reads a browser-suffixed key over the plain one', () => {
      setUserAgent(USER_AGENTS.macSafari);
      setAudioSettings({ use_web_audio: false, use_web_audio_safari: true });
      expect(shouldUseWebAudio()).toBe(true);
    });

    it('plays silence unless the call settings turn it off', () => {
      const player = playback['silentAudioPlayer'];
      const play = vi.spyOn(player, 'play').mockImplementation(() => {});
      setAudioSettings(undefined);
      playback.keepUnlocked();
      expect(play).toHaveBeenCalledTimes(1);
      playback.releaseUnlock();

      play.mockClear();
      setAudioSettings({ play_silence: false });
      playback.keepUnlocked();
      expect(play).not.toHaveBeenCalled();
      playback.releaseUnlock();
    });

    it('stops the silence when the call settings turn it off later', () => {
      const player = playback['silentAudioPlayer'];
      vi.spyOn(player, 'play').mockImplementation(() => {});
      const dispose = vi.spyOn(player, 'dispose');
      setAudioSettings(undefined);
      playback.keepUnlocked();
      expect(dispose).not.toHaveBeenCalled();

      setAudioSettings({ play_silence: false });
      expect(dispose).toHaveBeenCalled();
      playback.releaseUnlock();
    });
  });

  describe('audio: autoplay blocking on the Web Audio path', () => {
    const withContext = async (
      initialState: AudioContextState,
      test: (
        context: { state: AudioContextState; resume: Mock },
        setContextState: (state: AudioContextState) => void,
      ) => Promise<void>,
    ) => {
      vi.useFakeTimers();
      setUserAgent(USER_AGENTS.macSafari);
      const context = Object.assign(new EventTarget(), {
        state: initialState,
        currentTime: 0,
        destination: {},
        resume: vi.fn(async () => {}),
        suspend: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
        createMediaStreamSource: () => ({
          connect: (node: unknown) => node,
          disconnect: vi.fn(),
        }),
        createGain: () => ({
          gain: { value: 1 },
          connect: (node: unknown) => node,
          disconnect: vi.fn(),
        }),
      });
      const setContextState = (state: AudioContextState) => {
        context.state = state;
        context.dispatchEvent(new Event('statechange'));
      };
      const { AudioContext } = globalThis;
      globalThis.AudioContext = vi.fn(function () {
        return context;
      }) as unknown as typeof AudioContext;
      try {
        await test(context, setContextState);
      } finally {
        globalThis.AudioContext = AudioContext;
        setUserAgent(USER_AGENTS.chrome);
      }
    };

    const bindRemoteAudio = () => {
      playback.setUseWebAudio(true);
      const audioElement = nextElement();
      const play = vi.spyOn(audioElement, 'play').mockResolvedValue();
      const cleanup = playback.attach(newStream(), 'session-id');
      vi.runOnlyPendingTimers();
      return { audioElement, play, cleanup };
    };

    it('reports blocked audio until the shared context runs', async () => {
      await withContext('suspended', async (_, setContextState) => {
        const { audioElement, cleanup } = bindRemoteAudio();

        expect(isBlocked()).toBe(true);
        expect(blockedSessionIds()).toEqual(['session-id']);

        // the muted element playing doesn't mean the audio is audible
        audioElement.dispatchEvent(new Event('playing'));
        expect(isBlocked()).toBe(true);

        setContextState('running');
        expect(isBlocked()).toBe(false);
        cleanup();
      });
    });

    it('resumeAudio resumes the shared context', async () => {
      await withContext('suspended', async (context, setContextState) => {
        const { play, cleanup } = bindRemoteAudio();
        expect(isBlocked()).toBe(true);

        context.resume.mockClear();
        context.resume.mockImplementation(async () => {
          setContextState('running');
        });
        await playback.resume();

        expect(context.resume).toHaveBeenCalledTimes(1);
        expect(play).not.toHaveBeenCalled();
        expect(isBlocked()).toBe(false);
        cleanup();
      });
    });

    it('keeps reporting blocked audio when the context stays suspended', async () => {
      await withContext('suspended', async (context) => {
        const { cleanup } = bindRemoteAudio();
        context.resume.mockRejectedValue(new Error('NotAllowedError'));

        await playback.resume();

        expect(isBlocked()).toBe(true);
        cleanup();
        expect(isBlocked()).toBe(false);
      });
    });

    it('does not report an interrupted context as blocked', async () => {
      await withContext('running', async (context, setContextState) => {
        const { cleanup } = bindRemoteAudio();
        expect(isBlocked()).toBe(false);

        context.resume.mockClear();
        setContextState('interrupted');
        expect(isBlocked()).toBe(false);

        // a tap ends an interruption of a context that was running
        await playback.resume();
        expect(context.resume).toHaveBeenCalledTimes(1);
        cleanup();
      });
    });

    it('stops reporting blocked audio and never resumes once interrupted', async () => {
      await withContext('suspended', async (context, setContextState) => {
        const { cleanup } = bindRemoteAudio();
        expect(isBlocked()).toBe(true);

        context.resume.mockClear();
        setContextState('interrupted');
        expect(isBlocked()).toBe(false);

        await playback.resume();
        expect(context.resume).not.toHaveBeenCalled();
        cleanup();
      });
    });

    it('resumes an interrupted context that was running on a user gesture', async () => {
      await withContext('running', async (context, setContextState) => {
        const { cleanup } = bindRemoteAudio();
        context.resume.mockClear();
        setContextState('interrupted');

        await vi.advanceTimersByTimeAsync(30_000);
        expect(context.resume).not.toHaveBeenCalled();

        // a tap fires touchend and then click: one resume
        document.dispatchEvent(new Event('touchend'));
        document.dispatchEvent(new Event('click'));
        expect(context.resume).toHaveBeenCalledTimes(1);

        setContextState('running');
        context.resume.mockClear();
        document.dispatchEvent(new Event('click'));
        expect(context.resume).not.toHaveBeenCalled();
        cleanup();
      });
    });

    it('does not resume an interrupted context that never ran on a user gesture', async () => {
      await withContext('suspended', async (context, setContextState) => {
        const { cleanup } = bindRemoteAudio();
        setContextState('interrupted');
        context.resume.mockClear();

        document.dispatchEvent(new Event('click'));
        expect(context.resume).not.toHaveBeenCalled();
        cleanup();
      });
    });
  });

  describe('Safari 27 paused remote audio (WebKit bug 328988)', () => {
    afterEach(() => {
      playback.releaseUnlock();
      setUserAgent(USER_AGENTS.chrome);
    });

    const bindStuckAudioElement = (sessionId = 'session-id') => {
      const audioElement = nextElement({
        paused: { value: true, writable: true, configurable: true },
        readyState: { value: 4, writable: true, configurable: true },
        ended: { value: false, writable: true, configurable: true },
      });
      // Simulate Safari 27 leaving the element paused without rejecting with
      // NotAllowedError (e.g. InvisibleAutoplay interruption).
      const play = vi
        .spyOn(audioElement, 'play')
        .mockImplementation(() => new Promise(() => {}));
      const cleanup = playback.attach(newStream(), sessionId);
      return { audioElement, play, cleanup };
    };

    it('detects remote audio stuck paused after canplay and resumes it on the next user gesture', async () => {
      vi.useFakeTimers();
      setUserAgent(USER_AGENTS.macSafari);
      playback.keepUnlocked();

      const { audioElement, play, cleanup } = bindStuckAudioElement();
      await vi.advanceTimersByTimeAsync(0);
      expect(play).toHaveBeenCalledTimes(1);
      expect(isBlocked()).toBe(false);

      // Safari 27 fires loadedmetadata and canplay while paused stays true,
      // and never fires play, playing, or pause.
      audioElement.dispatchEvent(new Event('loadedmetadata'));
      audioElement.dispatchEvent(new Event('canplay'));

      // After the grace delay, the watchdog attempts play(); when that still
      // does not start playback, it marks the element blocked for the UI and
      // gesture recovery.
      await vi.advanceTimersByTimeAsync(2500);
      expect(play).toHaveBeenCalledTimes(2);
      expect(isBlocked()).toBe(true);
      expect(blockedSessionIds()).toEqual(['session-id']);

      // On the next user gesture, play() succeeds and clears the blocked state.
      play.mockImplementation(async () => {
        // @ts-expect-error simulate playback starting on gesture
        audioElement.paused = false;
        audioElement.dispatchEvent(new Event('playing'));
      });
      document.dispatchEvent(new Event('click'));
      await vi.advanceTimersByTimeAsync(0);

      expect(audioElement.paused).toBe(false);
      expect(isBlocked()).toBe(false);
      expect(blockedSessionIds()).toEqual([]);

      cleanup();
    });

    it('watches gestures on non-Safari WebKit hosts (e.g. macOS WKWebView)', async () => {
      vi.useFakeTimers();
      setUserAgent(USER_AGENTS.macWebView);
      playback.keepUnlocked();

      const { audioElement, play, cleanup } = bindStuckAudioElement();
      await vi.advanceTimersByTimeAsync(0);
      play.mockClear();
      play.mockImplementation(async () => {
        // @ts-expect-error simulate playback starting on gesture
        audioElement.paused = false;
        audioElement.dispatchEvent(new Event('playing'));
      });

      document.dispatchEvent(new Event('click'));
      await vi.advanceTimersByTimeAsync(0);

      expect(play).toHaveBeenCalledTimes(1);
      expect(audioElement.paused).toBe(false);

      cleanup();
    });
  });
});
