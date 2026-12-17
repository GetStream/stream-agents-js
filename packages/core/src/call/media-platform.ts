/**
 * What the slim call client behind `@stream-io/stream-agents/voice` needs from the platform it
 * runs on. React Native is the only one: `@stream-io/stream-agents-react-native` provides it,
 * on `@stream-io/react-native-webrtc-audio-only` or else the full `@stream-io/react-native-webrtc`.
 *
 * The WebRTC types are the DOM's, as stream-video-js uses them on React Native too: what
 * react-native-webrtc hands out has the same shape. Audio only: no camera, no screen share, no
 * data channel, since the audio-only WebRTC build refuses all three.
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
   * Plays a remote participant's audio, until the returned function is called. Left out on
   * React Native, where WebRTC plays every remote audio track on its own.
   */
  attachRemoteAudio?(stream: MediaStream, sessionId: string): () => void;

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
   * How loud this device's microphone is now, from 0 to 1, for the meter. Left out where the
   * call's own stats are all there is.
   */
  localLevel?(): number;

  /** Who is calling, for the SFU's join request and stats: `ClientDetails` in stream-video-js. */
  clientDetails(): Promise<PlatformDetails>;

  /** The device's thermal and power state, sent with the stats; left out where unknown. */
  deviceState?(): DeviceState | undefined;
}

/** The platform's part of the SFU's `ClientDetails`; the SDK's own part is the call client's. */
export type PlatformDetails = {
  readonly os: {
    /** `ios` or `android`. */
    readonly name: string;
    readonly version: string;
    readonly architecture: string;
  };
  readonly device: {
    readonly name: string;
    readonly version: string;
  };
  /** The WebRTC build's version, such as `156.0.8`. */
  readonly webrtcVersion: string;
  /**
   * Whether that build is the audio-only one: `@stream-io/react-native-webrtc-audio-only`
   * rather than the full package an app with Stream Video also has.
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
