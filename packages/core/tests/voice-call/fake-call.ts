import { StateStore } from '@stream-io/state-store';

import type {
  MediaCamera,
  MediaCameraFrame,
  MediaPlatform,
  VoiceCall,
  VoiceCallCredentials,
  VoiceCallOptions,
  VoiceCallState,
  VoiceParticipant,
} from '../../src/voice.js';
import { plugVoiceCalls } from '../../src/voice-call/calls.js';

/** A state store that says how many follow it, so a test sees a call let go of. */
class Observed<T extends Record<string, unknown>> extends StateStore<T> {
  get observed(): number {
    return this.handlers.size;
  }
}

/** What the next calls dialled do: a join that fails, or one held until the test lets it go. */
export type Script = {
  join?: unknown;
  held?: Promise<void> | undefined;
  /** Holds picking an output until the test lets it go. */
  output?: Promise<void> | undefined;
  /** What turning the microphone on rejects with, such as a refused permission. */
  microphone?: unknown;
};

/** Somebody on the call, from the fields a test names. */
export function participant(
  fields: Partial<VoiceParticipant> & { readonly userId: string },
): VoiceParticipant {
  return Object.freeze({
    sessionId: `${fields.userId}-session`,
    name: fields.userId,
    image: '',
    isLocal: false,
    publishesAudio: true,
    audioStream: undefined,
    isSpeaking: false,
    isDominantSpeaker: false,
    audioLevel: 0,
    joinedAt: undefined,
    ...fields,
  });
}

/**
 * An audio-only call held in memory: it records what was done to it in `log`, and the test
 * scripts who is on it and who speaks. Joining puts this device on it as `me`.
 */
export class FakeVoiceCall implements VoiceCall {
  readonly cid: string;
  readonly state = new Observed<VoiceCallState>(
    Object.freeze({
      callingState: 'idle',
      participants: Object.freeze([]),
      localParticipant: undefined,
      isMuted: false,
      isAudioBlocked: false,
      audioOutput: undefined,
    }),
  );
  /** What `remoteAudioLevel` answers, per session id. */
  readonly levels = new Map<string, number>();
  readonly options: VoiceCallOptions;
  private readonly log: string[];
  private readonly script: Script;

  constructor(options: VoiceCallOptions, log: string[], script: Script) {
    this.cid = `${options.type}:${options.id}`;
    this.options = options;
    this.log = log;
    this.script = script;
  }

  get type(): string {
    return this.options.type;
  }

  get id(): string {
    return this.options.id;
  }

  async join(
    options: { readonly create?: boolean; readonly muted?: boolean } = {},
  ): Promise<void> {
    this.log.push(`join ${JSON.stringify(options)}`);
    this.state.partialNext({ callingState: 'joining' });
    await this.script.held;
    if (this.script.join !== undefined) {
      this.state.partialNext({ callingState: 'idle' });
      throw this.script.join;
    }
    const me = participant({
      userId: this.options.credentials.userId,
      isLocal: true,
      publishesAudio: options.muted !== true,
    });
    this.state.partialNext({
      callingState: 'joined',
      isMuted: options.muted === true,
      localParticipant: me,
      participants: Object.freeze([me, ...this.remote()]),
    });
  }

  async setMuted(muted: boolean): Promise<void> {
    if (!muted && this.script.microphone !== undefined) {
      this.log.push('mic.failed');
      throw this.script.microphone;
    }
    this.log.push(muted ? 'mic.off' : 'mic.on');
    this.state.partialNext({ isMuted: muted });
  }

  async resumeAudio(): Promise<void> {
    this.log.push('audio.resume');
    this.state.partialNext({ isAudioBlocked: false });
  }

  async setAudioOutput(deviceId: string | undefined): Promise<void> {
    this.log.push(`audio.output ${deviceId ?? 'default'}`);
    await this.script.output;
    this.state.partialNext({ audioOutput: deviceId });
  }

  remoteAudioLevel(sessionId: string): number | null {
    return this.levels.get(sessionId) ?? null;
  }

  keepAudioUnlocked(): void {
    this.log.push('audio.unlock');
  }

  async leave(): Promise<void> {
    this.log.push('leave');
    this.state.partialNext({
      callingState: 'left',
      localParticipant: undefined,
      participants: Object.freeze([]),
    });
  }

  /** Puts `others` on the call beside this device, in place of whoever else was on it. */
  others(...others: VoiceParticipant[]): void {
    const { localParticipant } = this.state.getLatestValue();
    this.state.partialNext({
      participants: Object.freeze(
        localParticipant ? [localParticipant, ...others] : others,
      ),
    });
  }

  /** This device speaking, or not, at `audioLevel`. */
  speaking(isSpeaking: boolean, audioLevel = isSpeaking ? 0.5 : 0): void {
    const { localParticipant } = this.state.getLatestValue();
    if (!localParticipant) {
      return;
    }
    const me = Object.freeze({ ...localParticipant, isSpeaking, audioLevel });
    this.state.partialNext({
      localParticipant: me,
      participants: Object.freeze([me, ...this.remote()]),
    });
  }

  /** The call going through `callingState`, such as reconnecting, without anything else changing. */
  going(callingState: VoiceCallState['callingState']): void {
    this.state.partialNext({ callingState });
  }

  private remote(): VoiceParticipant[] {
    return this.state
      .getLatestValue()
      .participants.filter((each) => !each.isLocal);
  }
}

/**
 * A camera held in memory: it records what was done to it in `log`, and the test shows frames,
 * ends it by itself, refuses it or holds its start.
 */
export class FakeCamera implements MediaCamera {
  /** What the next start rejects with, such as a refused permission. */
  refuse: unknown;
  /** Holds the next starts until the test lets them go. */
  held: Promise<void> | undefined;
  /** The frames kept, by id: what `jpeg` loads. */
  readonly kept = new Map<number, string>();
  private readonly log: string[];
  private onFrame: ((frame: MediaCameraFrame) => void) | undefined;
  private onEnded: ((failure?: unknown) => void) | undefined;

  constructor(log: string[]) {
    this.log = log;
  }

  /** Whether it is on: started, and neither stopped nor ended since. */
  get isOn(): boolean {
    return this.onFrame !== undefined;
  }

  async start(
    onFrame: (frame: MediaCameraFrame) => void,
    onEnded: (failure?: unknown) => void,
  ): Promise<void> {
    this.log.push('camera.start');
    await this.held;
    if (this.refuse !== undefined) {
      this.log.push('camera.refused');
      throw this.refuse;
    }
    this.onFrame = onFrame;
    this.onEnded = onEnded;
  }

  stop(): void {
    this.log.push('camera.stop');
    this.onFrame = undefined;
    this.onEnded = undefined;
    this.kept.clear();
  }

  async jpeg(id: number): Promise<string> {
    const jpeg = this.kept.get(id);
    if (jpeg === undefined) {
      throw new Error(`frame ${id} is gone`);
    }
    return jpeg;
  }

  /** The camera keeping frame `id`, a JPEG of `jpeg`, taken at `capturedAt`. */
  shows(id: number, jpeg: string, capturedAt = Date.now()): void {
    this.kept.set(id, jpeg);
    this.onFrame?.({ id, capturedAt });
  }

  /** The camera going off by itself: failing with `failure`, or to the background without one. */
  ends(failure?: unknown): void {
    const onEnded = this.onEnded;
    this.onFrame = undefined;
    this.onEnded = undefined;
    this.kept.clear();
    onEnded?.(failure);
  }
}

/** A platform with nothing behind it, whose microphone reads `level` where one is given. */
export function fakePlatform(
  level?: () => number,
  camera?: MediaCamera,
): MediaPlatform {
  return {
    createPeerConnection: () => {
      throw new Error('a fake platform makes no peer connections');
    },
    getMicrophone: () => Promise.reject(new Error('no microphone')),
    onNetworkChange: () => () => undefined,
    clientDetails: async () => ({
      os: { name: 'ios', version: '18', architecture: 'arm64' },
      device: { name: 'iPhone', version: '16' },
      webrtcVersion: '156.0.8',
      webrtcAudioOnly: true,
    }),
    ...(level ? { localLevel: level } : {}),
    ...(camera ? { camera } : {}),
  };
}

/**
 * Dials fake calls for every voice session from now on, as `john` unless `credentials` says
 * otherwise, until the returned `restore` puts the real ones back. `calls` collects each call
 * dialled, and `script` is read as each is made.
 */
export function fakeCalls(
  log: string[],
  options: {
    readonly script?: () => Script;
    readonly platform?: MediaPlatform;
    readonly credentials?: () => Promise<VoiceCallCredentials>;
  } = {},
): { readonly calls: FakeVoiceCall[]; readonly restore: () => void } {
  const calls: FakeVoiceCall[] = [];
  const restore = plugVoiceCalls({
    factory: (dialled) => {
      const call = new FakeVoiceCall(dialled, log, options.script?.() ?? {});
      calls.push(call);
      return call;
    },
    platform: options.platform ?? fakePlatform(),
    credentials:
      options.credentials ??
      (async () => ({
        apiKey: 'key',
        userId: 'john',
        token: async () => 'token',
      })),
  });
  return { calls, restore };
}
