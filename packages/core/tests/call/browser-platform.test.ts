import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  browserMediaPlatform,
  type BrowserPlatformEnvironment,
  createBrowserPlatform,
  isBrowser,
} from '../../src/call/browser-platform.js';
import { BrowserAudioPlayback } from '../../src/call/playback/audio-playback.js';
import { ConfigurationError } from '../../src/errors/index.js';
import type { Session } from '../../src/session/session.js';
import { dial, plugVoiceCalls } from '../../src/voice-call/calls.js';

class FakeTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  end() {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
  /** As a browser's: stopped by the page, it fires no `ended`. */
  stop() {
    this.readyState = 'ended';
  }
}

class FakeStream {
  readonly track = new FakeTrack();
  getAudioTracks() {
    return [this.track];
  }
}

/** A page in memory: what the platform asked of it, and the levels it reads. */
const page = (options: { mediaDevices?: boolean; userAgent?: string } = {}) => {
  const log: string[] = [];
  const window = new EventTarget();
  const streams: FakeStream[] = [];
  let level: number | null = 0.4;
  const env: BrowserPlatformEnvironment = {
    peerConnection: (configuration) => {
      log.push(`pc ${JSON.stringify(configuration.iceServers)}`);
      return { configuration } as unknown as RTCPeerConnection;
    },
    mediaDevices: () =>
      options.mediaDevices === false
        ? undefined
        : ({
            getUserMedia: async (constraints: MediaStreamConstraints) => {
              log.push(`getUserMedia ${JSON.stringify(constraints)}`);
              const stream = new FakeStream();
              streams.push(stream);
              return stream as unknown as MediaStream;
            },
          } as unknown as MediaDevices),
    window: () => window as unknown as Window,
    navigator: () =>
      ({
        userAgent:
          options.userAgent ??
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
      }) as Navigator,
    level: () => ({
      read: () => level,
      stop: () => log.push('level.stop'),
    }),
  };
  return {
    env,
    log,
    window,
    streams,
    setLevel: (next: number | null) => {
      level = next;
    },
  };
};

describe('browser media platform', () => {
  it('makes peer connections on the page’s WebRTC', () => {
    const { env, log } = page();
    const platform = createBrowserPlatform(env);
    platform.createPeerConnection({ iceServers: [{ urls: 'stun:s.test' }] });
    assert.deepEqual(log, ['pc [{"urls":"stun:s.test"}]']);
  });

  it('opens the microphone with the call’s constraints, audio only', async () => {
    const { env, log } = page();
    const platform = createBrowserPlatform(env);
    await platform.getMicrophone({ echoCancellation: true });
    assert.deepEqual(log, ['getUserMedia {"audio":{"echoCancellation":true}}']);
  });

  it('says why when the page can not open the microphone, as over plain HTTP', async () => {
    const { env } = page({ mediaDevices: false });
    const platform = createBrowserPlatform(env);
    await assert.rejects(
      platform.getMicrophone({}),
      (error: unknown) =>
        error instanceof ConfigurationError && /HTTPS/.test(error.message),
    );
  });

  it('measures the open microphone, and stops once its track ends', async () => {
    const { env, log, streams, setLevel } = page();
    const platform = createBrowserPlatform(env);
    assert.equal(platform.localLevel?.(), 0, 'nothing before the microphone');

    await platform.getMicrophone({});
    assert.equal(platform.localLevel?.(), 0.4);
    setLevel(0.7);
    assert.equal(platform.localLevel?.(), 0.7);

    streams[0]!.track.end();
    assert.deepEqual(log.slice(-1), ['level.stop']);
    assert.equal(platform.localLevel?.(), 0);
  });

  it('stops measuring the microphone once the call stops its track, which fires no ended', async () => {
    const { env, log, streams } = page();
    const platform = createBrowserPlatform(env);
    await platform.getMicrophone({});

    // As the call does when it leaves or mutes: nothing asks for the level after.
    streams[0]!.track.stop();
    assert.deepEqual(log.slice(-1), ['level.stop']);
  });

  it('says the level is unknown while the meter can not hear, rather than silent', async () => {
    const { env, setLevel } = page();
    const platform = createBrowserPlatform(env);
    await platform.getMicrophone({});

    // A meter on a suspended audio context: the call's own word on who speaks takes over.
    setLevel(null);
    assert.equal(platform.localLevel?.(), null);
  });

  it('measures the latest microphone only', async () => {
    const { env, log, streams } = page();
    const platform = createBrowserPlatform(env);
    await platform.getMicrophone({});
    await platform.getMicrophone({});
    assert.equal(log.filter((l) => l === 'level.stop').length, 1);

    // the first one ending is no news
    streams[0]!.track.end();
    assert.equal(log.filter((l) => l === 'level.stop').length, 1);
    assert.equal(platform.localLevel?.(), 0.4);
  });

  it('follows the network through online and offline, until let go of', () => {
    const { env, window } = page();
    const platform = createBrowserPlatform(env);
    const seen: boolean[] = [];
    const stop = platform.onNetworkChange((online) => seen.push(online));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    stop();
    window.dispatchEvent(new Event('offline'));
    assert.deepEqual(seen, [false, true]);
  });

  it('plays the call itself, through the browser’s audio playback', () => {
    const { env } = page();
    const platform = createBrowserPlatform(env);
    const playback = platform.createAudioPlayback?.({
      trace: () => undefined,
      callSettings: () => undefined,
      watchCallSettings: () => () => undefined,
    });
    assert.ok(playback instanceof BrowserAudioPlayback);
  });

  it('has no audio session to hold, and no camera of its own', () => {
    const platform = createBrowserPlatform(page().env);
    assert.equal(platform.audioSession, undefined);
    assert.equal(platform.camera, undefined);
    assert.equal(platform.deviceState, undefined);
  });

  it('tells the SFU which browser it is', async () => {
    const platform = createBrowserPlatform(page().env);
    const details = await platform.clientDetails();
    assert.deepEqual(details.browser, { name: 'Safari', version: '18.2' });
    assert.equal(details.os.name, 'macOS');
    assert.equal(details.webrtcAudioOnly, false);
  });

  it('is one platform for the page', () => {
    assert.equal(browserMediaPlatform(), browserMediaPlatform());
  });
});

describe('dialling in a browser', () => {
  // all `dial` reads of the session: whose call it is, and who opened it
  const session = { id: 'sess_1', openedAs: '' } as unknown as Session;
  const credentials = async () => ({
    apiKey: 'key',
    userId: 'me',
    token: async () => 'jwt',
  });

  /** Runs `test` in a page: a window, a document and WebRTC, as a browser has. */
  const inBrowser = async (test: () => Promise<void>) => {
    const globals = globalThis as Record<string, unknown>;
    const saved = ['window', 'document', 'RTCPeerConnection'].map(
      (name) =>
        [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
    );
    globals['window'] = new EventTarget();
    globals['document'] = {};
    globals['RTCPeerConnection'] = class {};
    try {
      await test();
    } finally {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globals[name];
      }
    }
  };

  it('is not a browser without a window, a document and WebRTC', () => {
    assert.equal(isBrowser(), false);
  });

  it('calls on the browser when no platform is registered', async () => {
    const unplug = plugVoiceCalls({
      platform: undefined,
      factory: (options) => ({ options }) as never,
      credentials,
    });
    try {
      await inBrowser(async () => {
        assert.equal(isBrowser(), true);
        const { platform } = await dial(session);
        assert.equal(platform, browserMediaPlatform());
      });
    } finally {
      unplug();
    }
  });

  it('says where voice runs when there is neither a browser nor a registered platform', async () => {
    const unplug = plugVoiceCalls({
      platform: undefined,
      factory: (options) => ({ options }) as never,
      credentials,
    });
    try {
      await assert.rejects(dial(session), /run in a browser with WebRTC/);
    } finally {
      unplug();
    }
  });
});
