import {
  SfuEvent,
  SfuRequest,
} from '../../src/generated/sfu/video/sfu/event/events.js';
import { StateStore } from '@stream-io/state-store';

import type {
  AudioPlayback,
  AudioPlaybackState,
  MediaPlatform,
} from '../../src/call/media-platform.js';

/** A minimal audio-only offer, enough for the SDP helpers and `extractMid`. */
export const AUDIO_OFFER_SDP = [
  'v=0',
  'o=- 1 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:efghijklmnopqrstuvwxyz12',
  'a=mid:0',
  'a=sendonly',
  'a=rtpmap:111 opus/48000/2',
  'a=fmtp:111 minptime=10;useinbandfec=1',
  'a=rtpmap:63 red/48000/2',
  'a=fmtp:63 111/111',
  '',
].join('\r\n');

/** A track the fake microphone hands out. */
export class FakeTrack extends EventTarget {
  static next = 0;
  /** Every clone made, for a test to see what became of it; it empties this first. */
  static clones: FakeTrack[] = [];
  readonly id = `track-${FakeTrack.next++}`;
  readonly kind = 'audio';
  enabled = true;
  muted = false;
  readyState: MediaStreamTrackState = 'live';
  stop() {
    this.readyState = 'ended';
  }
  /** Ends by itself, as when the device goes away. */
  end() {
    this.readyState = 'ended';
    this.dispatchEvent(new Event('ended'));
  }
  clone(): FakeTrack {
    const clone = new FakeTrack();
    FakeTrack.clones.push(clone);
    return clone;
  }
}

export class FakeStream {
  id = `stream-${FakeTrack.next++}`;
  constructor(private readonly tracks: FakeTrack[] = [new FakeTrack()]) {}
  getTracks() {
    return this.tracks;
  }
  getAudioTracks() {
    return this.tracks;
  }
  getVideoTracks() {
    return [];
  }
  removeTrack(t: FakeTrack) {
    const i = this.tracks.indexOf(t);
    if (i !== -1) this.tracks.splice(i, 1);
  }
}

/** A peer connection that negotiates with itself: offers and answers are canned. */
export class FakePeerConnection extends EventTarget {
  static created: FakePeerConnection[] = [];
  signalingState: RTCSignalingState = 'stable';
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  currentRemoteDescription: RTCSessionDescriptionInit | null = null;
  closed = false;
  readonly transceivers: {
    mid: string | null;
    sender: {
      track: FakeTrack | null;
      replaceTrack: (t: FakeTrack | null) => Promise<void>;
      getParameters: () => { encodings: RTCRtpEncodingParameters[] };
      setParameters: (p: unknown) => Promise<void>;
    };
    stop: () => void;
  }[] = [];
  readonly config: RTCConfiguration;

  constructor(config: RTCConfiguration) {
    super();
    this.config = config;
    FakePeerConnection.created.push(this);
  }

  addTransceiver(
    trackOrKind: FakeTrack | string,
    init?: RTCRtpTransceiverInit,
  ) {
    const encodings = init?.sendEncodings ?? [];
    const sender = {
      track: typeof trackOrKind === 'string' ? null : trackOrKind,
      replaceTrack: async (t: FakeTrack | null) => {
        sender.track = t;
      },
      getParameters: () => ({ encodings }),
      setParameters: async () => undefined,
    };
    const transceiver = {
      mid: null as string | null,
      sender,
      stop: () => undefined,
    };
    this.transceivers.push(transceiver);
    return transceiver;
  }

  getTransceivers() {
    return this.transceivers;
  }

  async createOffer() {
    return { type: 'offer' as const, sdp: AUDIO_OFFER_SDP };
  }

  async createAnswer() {
    return {
      type: 'answer' as const,
      sdp: AUDIO_OFFER_SDP.replace('a=sendonly', 'a=recvonly'),
    };
  }

  async setLocalDescription(d: RTCSessionDescriptionInit) {
    if (d.type === 'rollback') {
      this.signalingState = 'stable';
      return;
    }
    this.localDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    this.transceivers.forEach((t, i) => (t.mid ??= String(i)));
  }

  async setRemoteDescription(d: RTCSessionDescriptionInit) {
    if (d.type === 'rollback') {
      this.signalingState = 'stable';
      return;
    }
    this.remoteDescription = d;
    this.currentRemoteDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
  }

  async addIceCandidate() {
    return undefined;
  }

  async getStats() {
    return new Map();
  }

  close() {
    this.closed = true;
    this.signalingState = 'closed';
  }
}

/** A `MediaPlatform` over the fakes, recording what the call asked of it. */
export const fakePlatform = (overrides: Partial<MediaPlatform> = {}) => {
  const networkListeners = new Set<(online: boolean) => void>();
  const attached: string[] = [];
  const platform: MediaPlatform & {
    setOnline(online: boolean): void;
    attached: string[];
    microphones: number;
  } = {
    microphones: 0,
    attached,
    createPeerConnection: (config) =>
      new FakePeerConnection(config) as unknown as RTCPeerConnection,
    getMicrophone: async () => {
      platform.microphones++;
      return new FakeStream() as unknown as MediaStream;
    },
    createAudioPlayback: () => fakeAudioPlayback(attached),
    onNetworkChange: (listener) => {
      networkListeners.add(listener);
      return () => networkListeners.delete(listener);
    },
    clientDetails: async () => ({
      os: { name: 'ios', version: '18.0', architecture: 'arm64' },
      device: { name: 'iPhone', version: '16' },
      webrtcVersion: '137',
      webrtcAudioOnly: true,
    }),
    deviceState: () => ({ thermalState: 'NOMINAL', isLowPowerMode: false }),
    setOnline: (online) => networkListeners.forEach((l) => l(online)),
    ...overrides,
  };
  return platform;
};

/** A WebSocket the test drives as the SFU. */
export class FakeWebSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static sockets: FakeWebSocket[] = [];
  /** Called with each socket as it is made, and with each request it is sent. */
  static onCreate: ((ws: FakeWebSocket) => void) | undefined;
  onRequest: ((request: SfuRequest) => void) | undefined;

  readonly url: string;
  binaryType = 'blob';
  readyState = FakeWebSocket.CONNECTING;
  readonly sent: SfuRequest[] = [];
  closedWith: { code: number; reason: string } | undefined;

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.sockets.push(this);
    FakeWebSocket.onCreate?.(this);
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.dispatchEvent(new Event('open'));
  }

  send(data: Uint8Array) {
    const request = SfuRequest.fromBinary(data);
    this.sent.push(request);
    this.onRequest?.(request);
  }

  /** Sends an SFU event to the client. */
  emit(event: SfuEvent['eventPayload']) {
    const bytes = SfuEvent.toBinary(SfuEvent.create({ eventPayload: event }));
    const data = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    );
    this.dispatchEvent(new MessageEvent('message', { data }));
  }

  close(code = 1000, reason = '') {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.closedWith = { code, reason };
    this.readyState = FakeWebSocket.CLOSED;
    const event = new Event('close') as Event & {
      code: number;
      reason: string;
    };
    Object.assign(event, { code, reason });
    this.dispatchEvent(event);
  }

  /** The requests of one kind the client sent. */
  requests<K extends NonNullable<SfuRequest['requestPayload']['oneofKind']>>(
    kind: K,
  ) {
    return this.sent
      .map((r) => r.requestPayload)
      .filter(
        (p): p is Extract<SfuRequest['requestPayload'], { oneofKind: K }> =>
          p.oneofKind === kind,
      );
  }
}

/** Installs the fake WebSocket globally; returns the restore. */
export const installFakeWebSocket = () => {
  const original = globalThis.WebSocket;
  FakeWebSocket.sockets = [];
  FakeWebSocket.onCreate = undefined;
  globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
  return () => {
    globalThis.WebSocket = original;
  };
};

export type FetchCall = { url: URL; init: RequestInit; body: unknown };
export type FakeResponse = {
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
};

/** Installs a fake `fetch`, answering with `handler`; returns the calls and the restore. */
export const installFakeFetch = (
  handler: (call: FetchCall) => FakeResponse | Promise<FakeResponse>,
) => {
  const original = globalThis.fetch;
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (
    input: string | URL | Request,
    init: RequestInit = {},
  ) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const rawBody = init.body;
    let body: unknown = undefined;
    if (typeof rawBody === 'string') {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    const call = { url, init, body };
    calls.push(call);
    const {
      status = 200,
      body: responseBody,
      headers = {},
    } = await handler(call);
    return new Response(JSON.stringify(responseBody), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
};

/** Resolves once `predicate` holds, polling each tick; rejects after `timeoutMs`. */
export const waitFor = async (predicate: () => boolean, timeoutMs = 2000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/**
 * An audio playback that keeps the session ids it plays in `attached`, as the browser's plays an
 * element per participant.
 */
export const fakeAudioPlayback = (
  attached: string[] = [],
): AudioPlayback & { calls: string[] } => {
  const calls: string[] = [];
  const state = new StateStore<AudioPlaybackState>({
    isBlocked: false,
    isInterrupted: false,
    outputDeviceId: undefined,
  });
  return {
    calls,
    state,
    attach: (_stream, sessionId) => {
      attached.push(sessionId);
      return () => {
        attached.splice(attached.indexOf(sessionId), 1);
      };
    },
    republished: (sessionId) => calls.push(`republished:${sessionId}`),
    remoteLevel: () => null,
    resume: async () => {
      calls.push('resume');
      state.partialNext({ isBlocked: false });
    },
    setOutputDevice: async (deviceId) => {
      calls.push(`output:${deviceId ?? 'default'}`);
      state.partialNext({ outputDeviceId: deviceId });
    },
    keepUnlocked: () => calls.push('keepUnlocked'),
    releaseUnlock: () => calls.push('releaseUnlock'),
    microphoneReleased: () => calls.push('microphoneReleased'),
    recoverStalled: () => calls.push('recoverStalled'),
    hasPlaying: () => attached.length > 0,
    dispose: async () => {
      calls.push('dispose');
    },
  };
};
