import type { StateStore } from '@stream-io/state-store';

import type { MediaPlatform } from './media-platform.js';

/**
 * Where this device is with the call: stream-video-js's `CallingState`, less what an audio-only
 * client that never rings cannot be in (`unknown`, `ringing`).
 */
export type VoiceCallingState =
  | 'idle'
  | 'joining'
  | 'joined'
  | 'reconnecting'
  | 'migrating'
  | 'reconnecting-failed'
  | 'offline'
  | 'left';

/**
 * Somebody on the call, as the SFU tells of them: the audio part of stream-video-js's
 * `StreamVideoParticipant`.
 */
export type VoiceParticipant = {
  /** This connection to the call; the same user joined twice has two. */
  readonly sessionId: string;
  readonly userId: string;
  readonly name: string;
  readonly image: string;
  /** Whether this is this device. */
  readonly isLocal: boolean;
  /** Whether the participant publishes audio, unmuted. */
  readonly publishesAudio: boolean;
  /** The participant's audio, once it is received; never this device's own. */
  readonly audioStream: MediaStream | undefined;
  readonly isSpeaking: boolean;
  readonly isDominantSpeaker: boolean;
  /** From 0 to 1, as the SFU last reported it. */
  readonly audioLevel: number;
  readonly joinedAt: Date | undefined;
};

/** The call as one value: `call.state`. */
export type VoiceCallState = {
  readonly callingState: VoiceCallingState;
  /** Everybody on the call, this device included once it has joined. */
  readonly participants: readonly VoiceParticipant[];
  readonly localParticipant: VoiceParticipant | undefined;
  /** Whether this device's microphone is off. */
  readonly isMuted: boolean;
  /**
   * Whether the browser's autoplay policy keeps the call from being heard: `resumeAudio()` from
   * a user gesture plays it, and so does any click, tap or key press on the page. Always false
   * on React Native.
   */
  readonly isAudioBlocked: boolean;
  /** The output device the call plays on, as `setAudioOutput` set it; undefined for the default. */
  readonly audioOutput: string | undefined;
};

/** Who the call is joined as, and how its tokens are had. */
export type VoiceCallCredentials = {
  readonly apiKey: string;
  readonly userId: string;
  /** A Stream token for `userId`, asked again whenever the coordinator says it expired. */
  readonly token: () => Promise<string>;
  /** The coordinator's base URL; Stream's own unless told otherwise. */
  readonly baseUrl?: string | undefined;
};

/** What a `VoiceCall` is made from. */
export type VoiceCallOptions = {
  /** `agent`, for an agent's call. */
  readonly type: string;
  readonly id: string;
  readonly credentials: VoiceCallCredentials;
  readonly platform: MediaPlatform;
};

/**
 * One audio-only call on the SFU: the coordinator's join, the SFU's socket and two peer
 * connections, one publishing the microphone and one receiving everybody else. Ported from
 * stream-video-js at the commit `scripts/sync-sfu-protocol.mts` pins; see the plan's «Source of
 * truth» for what was left out.
 */
export interface VoiceCall {
  /** `<type>:<id>`. */
  readonly cid: string;
  readonly state: StateStore<VoiceCallState>;
  /**
   * Joins with the microphone on unless `muted`. Rejects when the coordinator, the SFU or the
   * microphone fail past what stream-video-js retries.
   */
  join(options?: {
    readonly create?: boolean;
    readonly muted?: boolean;
  }): Promise<void>;
  setMuted(muted: boolean): Promise<void>;
  /**
   * Leaves the call and closes everything it opened. A leave asked for while another is under
   * way waits for it; one asked for once the call is left rejects, as stream-video-js's
   * `Call.leave` does (`Cannot leave call that has already been left.`).
   */
  leave(options?: { readonly reason?: string }): Promise<void>;
  /**
   * Plays what the browser's autoplay policy blocked, as stream-video-js's `call.resumeAudio()`
   * does. Call it from a user gesture. Nothing to do on React Native.
   */
  resumeAudio(): Promise<void>;
  /**
   * Plays the call on the output device `deviceId`, or the default one with `undefined`.
   * Rejects where the platform can't pick one: React Native, and browsers without `setSinkId`.
   * A device the browser then refuses, such as one unplugged, is logged rather than rejected,
   * as Stream Video does, and `audioOutput` still names it.
   */
  setAudioOutput(deviceId: string | undefined): Promise<void>;
  /** How loud the participant `sessionId` is as heard here, from 0 to 1; null where unknown. */
  remoteAudioLevel(sessionId: string): number | null;
  /**
   * Keeps the call able to play without another user gesture, as on iOS a silent element does.
   * Call it from the gesture that starts a call; `join` calls it too.
   */
  keepAudioUnlocked(): void;
}
