import type { StateStore } from '@stream-io/state-store';

/**
 * What the slim call client behind `@stream-io/stream-agents/voice` needs from the platform it
 * runs on: React Native, which `@stream-io/stream-agents-react-native` provides on
 * `@stream-io/react-native-webrtc-audio-only` or else the full `@stream-io/react-native-webrtc`,
 * and the browser, which the call client brings itself.
 *
 * The WebRTC types are the DOM's, as stream-video-js uses them on React Native too: what
 * react-native-webrtc hands out has the same shape. The call is audio only: no video, no screen
 * share, no data channel, since the audio-only WebRTC build refuses all three. The camera, where
 * there is one, stays on the device: see `camera`.
 */
export interface MediaPlatform {
  /** A peer connection on this platform's WebRTC. */
  createPeerConnection(configuration: RTCConfiguration): RTCPeerConnection;

  /**
   * The microphone, as a stream with one audio track. Rejects when the person refused it or
   * the device has none.
   */
  getMicrophone(constraints: MediaTrackConstraints): Promise<MediaStream>;

  /**
   * Plays the remote participants' audio for one call: made with the call, disposed of each
   * time it is left, and used again if it is joined again. Left out on React Native, where WebRTC plays every remote audio track on
   * its own. The browser's follows stream-video-js: an `<audio>` per participant, recovered when
   * it stops, and kept unlocked on iOS.
   */
  createAudioPlayback?(context: AudioPlaybackContext): AudioPlayback;

  /**
   * Calls `listener` each time the device goes online or offline, until the returned function
   * is called. The call client rejoins once it is back online (D12: this replaces
   * stream-video-js's `NetworkReachabilityChecker`).
   */
  onNetworkChange(listener: (online: boolean) => void): () => void;

  /**
   * The audio session, where the platform has one to hold: started before the microphone is
   * opened, stopped once the call is left. The voice call holds it alone while it is live
   * (see the AgentsAudio spec in the React Native SDK).
   */
  readonly audioSession?: {
    start(): Promise<void>;
    stop(): Promise<void>;
  };

  /**
   * How loud this device's microphone is now, from 0 to 1, for the meter, or null while the
   * platform can't hear it, such as a meter on a suspended audio context: the call's own stats
   * are used then. Left out where the call's own stats are all there is.
   */
  localLevel?(): number | null;

  /**
   * This device's camera, for the agent to look through. Left out where the platform has none
   * to offer, such as an app that did not opt into it: turning the camera on then fails.
   */
  readonly camera?: MediaCamera;

  /** Who is calling, for the SFU's join request and stats: `ClientDetails` in stream-video-js. */
  clientDetails(): Promise<PlatformDetails>;

  /** The device's thermal and power state, sent with the stats; left out where unknown. */
  deviceState?(): DeviceState | undefined;
}

/**
 * This device's camera, sampled for the agent and never sent on the call: a `VoiceSession`
 * turns it on and off, and answers the agent's `get_video_frames` with what it kept. The
 * platform picks the lens (the back one, or the front where there is no back one), samples a
 * frame every `CameraFrames.every` milliseconds, upright, at most `CameraFrames.longestSide`
 * pixels on its longest side, and keeps the newest `CameraFrames.keep` itself, encoded only as
 * the agent asks.
 */
export interface MediaCamera {
  /**
   * Asks for the camera permission where it was not given yet, and turns the camera on. Calls
   * `onFrame` with each frame it keeps, and `onEnded` once if the camera goes off by itself:
   * with why it failed, or with nothing when the app went to the background. Rejects when the
   * camera can't be had: the person refused it, the app did not declare it, or the device has
   * none.
   */
  start(
    onFrame: (frame: MediaCameraFrame) => void,
    onEnded: (failure?: unknown) => void,
  ): Promise<void>;
  /** Turns the camera off and forgets the frames it kept. Safe to call when off. */
  stop(): void;
  /** A frame `onFrame` named, as a base64 JPEG. Rejects once the frame is no longer kept. */
  jpeg(id: number): Promise<string>;
}

/** What a call hands the audio playback it makes. */
export type AudioPlaybackContext = {
  /** Records what playback did, for the call's stats, as stream-video-js traces it. */
  readonly trace: (tag: string, data: unknown) => void;
  /** The call's settings, once joined: `extra_opts.audio` tunes playback. */
  readonly callSettings: () => { readonly extra_opts?: unknown } | undefined;
  /** Calls `listener` each time the call's settings change, until the returned function is called. */
  readonly watchCallSettings: (listener: () => void) => () => void;
};

/** Whether the browser keeps the agent from being heard, and where it plays. */
export type AudioPlaybackState = {
  /**
   * Whether the browser's autoplay policy keeps remote audio from playing: `resume()` from a
   * user gesture plays it, and so does any click, tap or key press on the page.
   */
  readonly isBlocked: boolean;
  /**
   * Whether the system interrupted playback, as a phone call or an alarm does on iOS:
   * stream-video-js's `call.state.mediaInterrupted`.
   */
  readonly isInterrupted: boolean;
  /** The output device remote audio plays on, as `setOutputDevice` set it; the default if unset. */
  readonly outputDeviceId: string | undefined;
};

/**
 * The remote participants' audio of one call, as a platform plays it: stream-video-js's
 * `DynascaleManager` audio half, with its `BlockedAudioTracker` and speaker selection.
 */
export interface AudioPlayback {
  /**
   * Plays `stream`, the audio of the participant `sessionId`, until the returned function is
   * called. Attaching another stream for the same participant replaces it in place: the earlier
   * returned function then does nothing.
   */
  attach(stream: MediaStream, sessionId: string): () => void;
  /** The participant `sessionId` published audio again: a paused element is played again. */
  republished(sessionId: string): void;
  /** How loud the participant `sessionId` is now, from 0 to 1, as heard here; null if unknown. */
  remoteLevel(sessionId: string): number | null;
  readonly state: StateStore<AudioPlaybackState>;
  /** Plays what the autoplay policy blocked. Call it from a user gesture. */
  resume(): Promise<void>;
  /**
   * Plays remote audio on the output device `deviceId`, or the default one with `undefined`.
   * Rejects where the browser can't pick one. A device it then refuses is logged, not rejected.
   */
  setOutputDevice(deviceId: string | undefined): Promise<void>;
  /** Keeps playback unlocked for audio that comes later: as the call is joined, or on a tap. */
  keepUnlocked(): void;
  /** Lets go of what `keepUnlocked` holds: a join that failed. */
  releaseUnlock(): void;
  /** The microphone was let go of: iOS takes its audio route back. */
  microphoneReleased(): void;
  /** Reloads remote audio that arrives but is not played out, as the stall detector reports it. */
  recoverStalled(trackIds: string[], allStalled: boolean): void;
  /** Whether any remote audio plays through an element, which `recoverStalled` can recover. */
  hasPlaying(): boolean;
  dispose(): Promise<void>;
}

/** A frame the camera kept: its id, to load it with `jpeg`, and when it was taken. */
export type MediaCameraFrame = {
  readonly id: number;
  /** When it was taken, in Unix milliseconds. */
  readonly capturedAt: number;
};

/** The platform's part of the SFU's `ClientDetails`; the SDK's own part is the call client's. */
export type PlatformDetails = {
  readonly os: {
    /** Such as `ios`, `android`, `macOS` or `Windows`. */
    readonly name: string;
    readonly version: string;
    readonly architecture: string;
  };
  readonly device: {
    readonly name: string;
    readonly version: string;
  };
  /** The browser, where the call runs in one: its name and version, such as `Chrome` `131.0`. */
  readonly browser?: {
    readonly name: string;
    readonly version: string;
  };
  /** The WebRTC build's version, such as `156.0.8`; in a browser, the browser's version. */
  readonly webrtcVersion: string;
  /**
   * Whether that build is the audio-only one: `@stream-io/react-native-webrtc-audio-only`
   * rather than the full package an app with Stream Video also has. False in a browser.
   */
  readonly webrtcAudioOnly: boolean;
};

/**
 * The thermal and power state, as stream-video-js's `setThermalState` and `setPowerState` take
 * it: the thermal state by its name in the SFU's `AndroidThermalState` or `AppleThermalState`.
 */
export type DeviceState = {
  readonly thermalState: string | undefined;
  readonly isLowPowerMode: boolean;
};
