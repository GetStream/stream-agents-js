import { StateStore } from '@stream-io/state-store';

import type {
  AudioPlayback,
  AudioPlaybackState,
  DeviceState,
  MediaPlatform,
  PlatformDetails,
} from '../../src/call/media-platform.js';

/*
 * A `MediaPlatform` for Node: no media, but peer connections that produce SDP and ICE events
 * the way a WebRTC build does, so the signalling around them can be asserted. Each one keeps
 * what was done to it, in order.
 */

let ids = 0;
const nextId = (prefix: string) => `${prefix}-${++ids}`;

/** One thing done to a fake peer connection. */
export type PcOperation =
  | {
      op: 'addTransceiver';
      kind: string;
      direction: RTCRtpTransceiverDirection | undefined;
      trackId: string | undefined;
    }
  | { op: 'createOffer'; iceRestart: boolean }
  | { op: 'createAnswer' }
  | {
      op: 'setLocalDescription';
      type: RTCSdpType | undefined;
      sdp: string | undefined;
    }
  | {
      op: 'setRemoteDescription';
      type: RTCSdpType | undefined;
      sdp: string | undefined;
    }
  | { op: 'addIceCandidate'; candidate: RTCIceCandidateInit | undefined }
  | { op: 'restartIce' }
  | { op: 'getStats' }
  | { op: 'close' };

export class FakeMediaStreamTrack extends EventTarget {
  readonly id = nextId('track');
  readonly label = 'Fake microphone';
  readonly contentHint = '';
  enabled = true;
  muted = false;
  readyState: MediaStreamTrackState = 'live';
  onended: ((ev: Event) => void) | null = null;
  onmute: ((ev: Event) => void) | null = null;
  onunmute: ((ev: Event) => void) | null = null;
  readonly clones: FakeMediaStreamTrack[] = [];

  constructor(readonly kind: 'audio' | 'video' = 'audio') {
    super();
  }

  stop(): void {
    this.readyState = 'ended';
  }

  clone(): FakeMediaStreamTrack {
    const clone = new FakeMediaStreamTrack(this.kind);
    clone.enabled = this.enabled;
    this.clones.push(clone);
    return clone;
  }

  getSettings(): MediaTrackSettings {
    return { deviceId: 'default', channelCount: 1, sampleRate: 48000 };
  }

  getConstraints(): MediaTrackConstraints {
    return {};
  }

  getCapabilities(): MediaTrackCapabilities {
    return {};
  }

  async applyConstraints(): Promise<void> {}

  /** Ends the track as the system would, firing `ended`. */
  end(): void {
    this.readyState = 'ended';
    const event = new Event('ended');
    this.onended?.(event);
    this.dispatchEvent(event);
  }
}

export class FakeMediaStream extends EventTarget {
  readonly id = nextId('stream');
  active = true;
  private readonly tracks: FakeMediaStreamTrack[];

  constructor(tracks: FakeMediaStreamTrack[] = []) {
    super();
    this.tracks = [...tracks];
  }

  getTracks(): FakeMediaStreamTrack[] {
    return [...this.tracks];
  }

  getAudioTracks(): FakeMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'audio');
  }

  getVideoTracks(): FakeMediaStreamTrack[] {
    return this.tracks.filter((t) => t.kind === 'video');
  }

  getTrackById(id: string): FakeMediaStreamTrack | null {
    return this.tracks.find((t) => t.id === id) ?? null;
  }

  addTrack(track: FakeMediaStreamTrack): void {
    if (!this.tracks.includes(track)) this.tracks.push(track);
  }

  removeTrack(track: FakeMediaStreamTrack): void {
    const i = this.tracks.indexOf(track);
    if (i >= 0) this.tracks.splice(i, 1);
  }

  clone(): FakeMediaStream {
    return new FakeMediaStream(this.tracks.map((t) => t.clone()));
  }
}

class FakeSender {
  track: FakeMediaStreamTrack | null;
  private parameters: RTCRtpSendParameters;

  constructor(
    track: FakeMediaStreamTrack | null,
    encodings: RTCRtpEncodingParameters[],
  ) {
    this.track = track;
    this.parameters = {
      encodings,
      transactionId: nextId('tx'),
      codecs: [],
      headerExtensions: [],
      rtcp: {},
    } as RTCRtpSendParameters;
  }

  async replaceTrack(track: FakeMediaStreamTrack | null): Promise<void> {
    this.track = track;
  }

  getParameters(): RTCRtpSendParameters {
    return this.parameters;
  }

  async setParameters(parameters: RTCRtpSendParameters): Promise<void> {
    this.parameters = parameters;
  }

  async getStats(): Promise<RTCStatsReport> {
    return new Map() as unknown as RTCStatsReport;
  }

  setStreams(): void {}
}

class FakeTransceiver {
  mid: string | null = null;
  currentDirection: RTCRtpTransceiverDirection | null = null;
  stopped = false;
  readonly receiver = {
    track: new FakeMediaStreamTrack('audio'),
    getStats: async () => new Map(),
  };

  constructor(
    readonly kind: string,
    public direction: RTCRtpTransceiverDirection,
    readonly sender: FakeSender,
  ) {}

  stop(): void {
    this.stopped = true;
    this.direction = 'stopped';
  }

  setCodecPreferences(): void {}
}

/** A peer connection that negotiates on paper. */
export class FakePeerConnection extends EventTarget {
  readonly id = nextId('pc');
  readonly operations: PcOperation[] = [];
  readonly transceivers: FakeTransceiver[] = [];
  readonly addedCandidates: RTCIceCandidateInit[] = [];

  signalingState: RTCSignalingState = 'stable';
  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescription | null = null;
  currentLocalDescription: RTCSessionDescription | null = null;
  currentRemoteDescription: RTCSessionDescription | null = null;
  pendingLocalDescription: RTCSessionDescription | null = null;
  pendingRemoteDescription: RTCSessionDescription | null = null;
  closed = false;

  onicecandidate: ((ev: Event) => void) | null = null;
  ontrack: ((ev: Event) => void) | null = null;
  onconnectionstatechange: ((ev: Event) => void) | null = null;
  oniceconnectionstatechange: ((ev: Event) => void) | null = null;
  onicegatheringstatechange: ((ev: Event) => void) | null = null;
  onsignalingstatechange: ((ev: Event) => void) | null = null;
  onnegotiationneeded: ((ev: Event) => void) | null = null;
  onicecandidateerror: ((ev: Event) => void) | null = null;

  private ufrag = '';
  private generation = 0;

  constructor(readonly configuration: RTCConfiguration) {
    super();
  }

  getConfiguration(): RTCConfiguration {
    return this.configuration;
  }

  setConfiguration(): void {}

  addTransceiver(
    trackOrKind: FakeMediaStreamTrack | string,
    init: RTCRtpTransceiverInit = {},
  ): FakeTransceiver {
    const track = typeof trackOrKind === 'string' ? null : trackOrKind;
    const kind =
      typeof trackOrKind === 'string' ? trackOrKind : trackOrKind.kind;
    this.operations.push({
      op: 'addTransceiver',
      kind,
      direction: init.direction,
      trackId: track?.id,
    });
    const transceiver = new FakeTransceiver(
      kind,
      init.direction ?? 'sendrecv',
      new FakeSender(track, [...(init.sendEncodings ?? [])]),
    );
    this.transceivers.push(transceiver);
    return transceiver;
  }

  addTrack(track: FakeMediaStreamTrack): FakeSender {
    return this.addTransceiver(track, { direction: 'sendonly' }).sender;
  }

  getTransceivers(): FakeTransceiver[] {
    return [...this.transceivers];
  }

  getSenders(): FakeSender[] {
    return this.transceivers.map((t) => t.sender);
  }

  getReceivers(): FakeTransceiver['receiver'][] {
    return this.transceivers.map((t) => t.receiver);
  }

  async createOffer(
    options: RTCOfferOptions = {},
  ): Promise<RTCSessionDescriptionInit> {
    const iceRestart = options.iceRestart ?? false;
    this.operations.push({ op: 'createOffer', iceRestart });
    if (!this.ufrag || iceRestart)
      this.ufrag = `ufrag${this.id.replace(/\D/g, '')}g${++this.generation}`;
    return { type: 'offer', sdp: this.offerSdp() };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    this.operations.push({ op: 'createAnswer' });
    const offer = this.remoteDescription?.sdp;
    if (!offer || this.signalingState !== 'have-remote-offer') {
      throw new DOMException('No remote offer to answer', 'InvalidStateError');
    }
    if (!this.ufrag)
      this.ufrag = `ufrag${this.id.replace(/\D/g, '')}g${++this.generation}`;
    return { type: 'answer', sdp: this.answerSdp(offer) };
  }

  async setLocalDescription(
    description?: RTCSessionDescriptionInit,
  ): Promise<void> {
    this.operations.push({
      op: 'setLocalDescription',
      type: description?.type,
      sdp: description?.sdp,
    });
    if (description?.type === 'rollback') {
      this.localDescription = this.currentLocalDescription;
      this.pendingLocalDescription = null;
      this.setSignalingState('stable');
      return;
    }
    const sdp = description?.sdp ?? '';
    const desc = {
      type: description?.type ?? 'offer',
      sdp,
      toJSON: () => ({ type: description?.type, sdp }),
    } as RTCSessionDescription;
    this.localDescription = desc;
    if (desc.type === 'offer') {
      this.pendingLocalDescription = desc;
      this.transceivers.forEach((t, i) => (t.mid ??= String(i)));
      this.setSignalingState('have-local-offer');
    } else {
      this.currentLocalDescription = desc;
      this.currentRemoteDescription = this.remoteDescription;
      this.pendingRemoteDescription = null;
      this.setSignalingState('stable');
    }
    this.gather();
  }

  async setRemoteDescription(
    description: RTCSessionDescriptionInit,
  ): Promise<void> {
    this.operations.push({
      op: 'setRemoteDescription',
      type: description.type,
      sdp: description.sdp,
    });
    if (description.type === 'rollback') {
      this.remoteDescription = this.currentRemoteDescription;
      this.pendingRemoteDescription = null;
      this.setSignalingState('stable');
      return;
    }
    const sdp = description.sdp ?? '';
    const desc = {
      type: description.type,
      sdp,
      toJSON: () => ({ type: description.type, sdp }),
    } as RTCSessionDescription;
    this.remoteDescription = desc;
    if (desc.type === 'offer') {
      this.pendingRemoteDescription = desc;
      const mids = [...sdp.matchAll(/^a=mid:(\S+)$/gm)].map((m) => m[1] ?? '');
      while (this.transceivers.length < mids.length) {
        const t = new FakeTransceiver(
          'audio',
          'recvonly',
          new FakeSender(null, []),
        );
        this.transceivers.push(t);
      }
      mids.forEach((mid, i) => {
        const t = this.transceivers[i];
        if (t) t.mid = mid;
      });
      this.setSignalingState('have-remote-offer');
    } else {
      if (this.signalingState !== 'have-local-offer') {
        throw new DOMException('Not expecting an answer', 'InvalidStateError');
      }
      this.currentRemoteDescription = desc;
      this.currentLocalDescription = this.localDescription;
      this.pendingLocalDescription = null;
      this.setSignalingState('stable');
    }
  }

  async addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
    this.operations.push({
      op: 'addIceCandidate',
      candidate: candidate ?? undefined,
    });
    if (!this.remoteDescription) {
      throw new DOMException(
        'The remote description was null',
        'InvalidStateError',
      );
    }
    if (candidate) this.addedCandidates.push(candidate);
  }

  restartIce(): void {
    this.operations.push({ op: 'restartIce' });
  }

  async getStats(): Promise<RTCStatsReport> {
    this.operations.push({ op: 'getStats' });
    return new Map() as unknown as RTCStatsReport;
  }

  close(): void {
    if (this.closed) return;
    this.operations.push({ op: 'close' });
    this.closed = true;
    this.signalingState = 'closed';
    this.connectionState = 'closed';
    this.iceConnectionState = 'closed';
  }

  createDataChannel(): never {
    throw new DOMException(
      'The audio-only build has no data channels',
      'NotSupportedError',
    );
  }

  /** Gathers one local candidate, as `icecandidate` after `setLocalDescription`. */
  emitLocalCandidate(
    candidate = `candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host generation 0 ufrag ${this.ufrag} network-id 1`,
  ): RTCIceCandidateInit {
    const init: RTCIceCandidateInit = {
      candidate,
      sdpMid: '0',
      sdpMLineIndex: 0,
      usernameFragment: this.ufrag,
    };
    const event = Object.assign(new Event('icecandidate'), {
      candidate: { ...init, toJSON: () => init },
    });
    this.onicecandidate?.(event);
    this.dispatchEvent(event);
    return init;
  }

  /** Ends gathering, with the `null` candidate. */
  endOfCandidates(): void {
    this.iceGatheringState = 'complete';
    const event = Object.assign(new Event('icecandidate'), { candidate: null });
    this.onicecandidate?.(event);
    this.dispatchEvent(event);
  }

  /** Moves the connection (and ICE) state, firing the change events. */
  setConnectionState(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.iceConnectionState =
      state === 'connected'
        ? 'connected'
        : state === 'connecting'
          ? 'checking'
          : (state as RTCIceConnectionState);
    const ice = new Event('iceconnectionstatechange');
    this.oniceconnectionstatechange?.(ice);
    this.dispatchEvent(ice);
    const change = new Event('connectionstatechange');
    this.onconnectionstatechange?.(change);
    this.dispatchEvent(change);
  }

  /** Delivers a remote track, as `track` after an answered subscriber offer. */
  emitRemoteTrack(streamId: string): FakeMediaStream {
    const track = new FakeMediaStreamTrack('audio');
    const stream = new FakeMediaStream([track]);
    Object.defineProperty(stream, 'id', { value: streamId });
    const transceiver = this.transceivers.find((t) => t.kind === 'audio');
    const event = Object.assign(new Event('track'), {
      track,
      streams: [stream],
      receiver: transceiver?.receiver,
      transceiver,
    });
    this.ontrack?.(event);
    this.dispatchEvent(event);
    return stream;
  }

  /** The ICE ufrag of the latest local description. */
  get localUfrag(): string {
    return this.ufrag;
  }

  private setSignalingState(state: RTCSignalingState) {
    this.signalingState = state;
    const event = new Event('signalingstatechange');
    this.onsignalingstatechange?.(event);
    this.dispatchEvent(event);
  }

  private gather() {
    if (this.iceGatheringState === 'gathering') return;
    this.iceGatheringState = 'gathering';
    const event = new Event('icegatheringstatechange');
    this.onicegatheringstatechange?.(event);
    this.dispatchEvent(event);
  }

  private offerSdp(): string {
    const lines = [
      'v=0',
      `o=- ${this.id.replace(/\D/g, '')} 2 IN IP4 127.0.0.1`,
      's=-',
      't=0 0',
      `a=group:BUNDLE ${this.transceivers.map((_, i) => i).join(' ')}`,
    ];
    this.transceivers.forEach((t, i) =>
      lines.push(
        ...this.mSection(t.kind, String(i), t.direction, t.sender.track?.id),
      ),
    );
    return `${lines.join('\r\n')}\r\n`;
  }

  private answerSdp(offer: string): string {
    const sections = offer.split(/\r\nm=/).slice(1);
    const lines = [
      'v=0',
      `o=- ${this.id.replace(/\D/g, '')} 2 IN IP4 127.0.0.1`,
      's=-',
      't=0 0',
    ];
    const mids: string[] = [];
    for (const section of sections) {
      const kind = section.startsWith('video') ? 'video' : 'audio';
      const mid = /\r\na=mid:(\S+)/.exec(section)?.[1] ?? String(mids.length);
      const offered = /\r\na=(sendonly|recvonly|sendrecv|inactive)/.exec(
        section,
      )?.[1];
      const direction: RTCRtpTransceiverDirection =
        offered === 'sendonly'
          ? 'recvonly'
          : offered === 'recvonly'
            ? 'sendonly'
            : 'sendrecv';
      mids.push(mid);
      lines.push(...this.mSection(kind, mid, direction, undefined, 'active'));
    }
    lines.splice(4, 0, `a=group:BUNDLE ${mids.join(' ')}`);
    return `${lines.join('\r\n')}\r\n`;
  }

  private mSection(
    kind: string,
    mid: string,
    direction: RTCRtpTransceiverDirection,
    trackId: string | undefined,
    setup = 'actpass',
  ): string[] {
    const media =
      kind === 'video'
        ? ['m=video 9 UDP/TLS/RTP/SAVPF 96', 'a=rtpmap:96 VP8/90000']
        : [
            'm=audio 9 UDP/TLS/RTP/SAVPF 111 63',
            'a=rtpmap:111 opus/48000/2',
            'a=fmtp:111 minptime=10;useinbandfec=1',
            'a=rtpmap:63 red/48000/2',
          ];
    const [mline, ...codecs] = media;
    return [
      mline ?? '',
      'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${this.ufrag}`,
      'a=ice-pwd:fakepasswordfakepassword',
      'a=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
      `a=setup:${setup}`,
      `a=mid:${mid}`,
      `a=${direction}`,
      ...(trackId ? [`a=msid:- ${trackId}`] : []),
      'a=rtcp-mux',
      ...codecs,
    ];
  }
}

/** What the fake platform was asked to do, in order. */
export type PlatformOperation =
  | { op: 'createPeerConnection'; pc: FakePeerConnection }
  | { op: 'getMicrophone'; constraints: MediaTrackConstraints }
  | { op: 'playback.attach'; sessionId: string }
  | { op: 'playback.detach'; sessionId: string }
  | { op: 'playback.dispose' }
  | { op: 'audioSession.start' }
  | { op: 'audioSession.stop' }
  | { op: 'clientDetails' };

export const PLATFORM_DETAILS: PlatformDetails = {
  os: { name: 'ios', version: '18.2', architecture: 'arm64' },
  device: { name: 'iPhone', version: 'iPhone16,1' },
  webrtcVersion: '156.0.8',
  webrtcAudioOnly: true,
};

/** The `MediaPlatform` the scenarios hand the client. */
export class FakePlatform implements MediaPlatform {
  readonly operations: PlatformOperation[] = [];
  readonly peerConnections: FakePeerConnection[] = [];
  readonly microphones: FakeMediaStream[] = [];
  /** Rejects the next `getMicrophone` with this, once. */
  microphoneError: Error | undefined;
  online = true;
  deviceStateValue: DeviceState | undefined = {
    thermalState: 'nominal',
    isLowPowerMode: false,
  };

  private readonly networkListeners = new Set<(online: boolean) => void>();

  readonly audioSession = {
    start: async (): Promise<void> => {
      this.operations.push({ op: 'audioSession.start' });
    },
    stop: async (): Promise<void> => {
      this.operations.push({ op: 'audioSession.stop' });
    },
  };

  createPeerConnection(configuration: RTCConfiguration): RTCPeerConnection {
    const pc = new FakePeerConnection(configuration);
    this.peerConnections.push(pc);
    this.operations.push({ op: 'createPeerConnection', pc });
    return pc as unknown as RTCPeerConnection;
  }

  async getMicrophone(
    constraints: MediaTrackConstraints,
  ): Promise<MediaStream> {
    this.operations.push({ op: 'getMicrophone', constraints });
    const error = this.microphoneError;
    if (error) {
      this.microphoneError = undefined;
      throw error;
    }
    const stream = new FakeMediaStream([new FakeMediaStreamTrack('audio')]);
    this.microphones.push(stream);
    return stream as unknown as MediaStream;
  }

  createAudioPlayback(): AudioPlayback {
    const operations = this.operations;
    return {
      state: new StateStore<AudioPlaybackState>({
        isBlocked: false,
        isInterrupted: false,
        outputDeviceId: undefined,
      }),
      attach: (_stream, sessionId) => {
        operations.push({ op: 'playback.attach', sessionId });
        return () => operations.push({ op: 'playback.detach', sessionId });
      },
      republished: () => undefined,
      remoteLevel: () => null,
      resume: async () => undefined,
      setOutputDevice: async () => undefined,
      keepUnlocked: () => undefined,
      releaseUnlock: () => undefined,
      microphoneReleased: () => undefined,
      recoverStalled: () => undefined,
      hasPlaying: () => false,
      dispose: async () => {
        operations.push({ op: 'playback.dispose' });
      },
    };
  }

  onNetworkChange(listener: (online: boolean) => void): () => void {
    this.networkListeners.add(listener);
    return () => this.networkListeners.delete(listener);
  }

  /** Tells the client the device went offline or back online. */
  setOnline(online: boolean): void {
    this.online = online;
    for (const listener of [...this.networkListeners]) listener(online);
  }

  get networkListenerCount(): number {
    return this.networkListeners.size;
  }

  localLevel(): number {
    return 0.25;
  }

  async clientDetails(): Promise<PlatformDetails> {
    this.operations.push({ op: 'clientDetails' });
    return PLATFORM_DETAILS;
  }

  deviceState(): DeviceState | undefined {
    return this.deviceStateValue;
  }

  /** Peer connections that published a track: the publishers, oldest first. */
  get publishers(): FakePeerConnection[] {
    return this.peerConnections.filter((pc) =>
      pc.operations.some(
        (o) => o.op === 'addTransceiver' && o.trackId !== undefined,
      ),
    );
  }

  /** Peer connections that were sent an offer: the subscribers, oldest first. */
  get subscribers(): FakePeerConnection[] {
    return this.peerConnections.filter((pc) =>
      pc.operations.some(
        (o) => o.op === 'setRemoteDescription' && o.type === 'offer',
      ),
    );
  }

  /**
   * Throwaway peer connections: created, given transceivers without a track, asked for an
   * offer and closed, never negotiated. stream-video-js makes two per SFU join for the
   * generic SDPs (rtc/codecs.ts:12-32).
   */
  get throwaways(): FakePeerConnection[] {
    return this.peerConnections.filter(
      (pc) =>
        pc.closed &&
        pc.operations.some((o) => o.op === 'createOffer') &&
        !pc.operations.some(
          (o) =>
            o.op === 'setLocalDescription' || o.op === 'setRemoteDescription',
        ),
    );
  }
}
