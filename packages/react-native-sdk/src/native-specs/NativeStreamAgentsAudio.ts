import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec of the native audio module behind voice on `@stream-io/stream-agents/voice`: what
 * Stream Video's `callManager` does for `./video` calls, without Stream Video. It routes the call's
 * audio, holds the platform's audio session while a call is live, and tells the call client about
 * the device for the SFU.
 *
 * Who holds the audio session:
 *
 * - **A live voice call holds it alone**, from `start` until `stop`. On iOS that means
 *   `AVAudioSession` in `.playAndRecord` / `.voiceChat`, configured through WebRTC's
 *   `RTCAudioSession` (`lockForConfiguration`, `useManualAudio` left off) so WebRTC's own audio
 *   unit sees the same configuration. On Android it means `MODE_IN_COMMUNICATION`, audio focus,
 *   and a foreground service of type `microphone` (required on Android 14 and later).
 * - **Dictation is refused while a call is live** (`isActive()` is true). The composer hides it,
 *   and the native dictation module also refuses to start, with the error code `voice-active`.
 *   Dictation's `.record` / `.measurement` session would otherwise cut off the call's microphone.
 * - **Dictation that is running when a call starts is cancelled first.** `start` waits until it
 *   has stopped.
 * - **`stop` hands the session back**: iOS deactivates with `.notifyOthersOnDeactivation`, and
 *   Android abandons focus, restores the mode the app had before, and stops the service.
 * - A `./video` app keeps using Stream Video's `callManager`. Both never run in one app, because
 *   `./voice` is only taken where the audio-only WebRTC package is installed.
 *
 * Events go through `addListener` / `removeListeners` and a `NativeEventEmitter`, as dictation's
 * do:
 *
 * - `audioRouteChange`: `{ route: AudioRoute }`
 * - `audioInterruption`: `{ began: boolean }`
 * - `thermalStateChange`: `{ thermalState: string }`
 * - `powerModeChange`: `{ isLowPowerMode: boolean }`
 */

/** Where the call is heard. */
export type AudioRoute = 'speaker' | 'earpiece' | 'headset' | 'bluetooth';

export type AudioStartOptions = {
  /**
   * Where the call is heard while nothing is plugged in: the speaker, since an agent you talk to
   * is used hands-free, as on iOS's and Android's `VoiceSession`. Defaults to `speaker`.
   */
  route?: 'speaker' | 'earpiece';
};

/** The device, for the SFU's `ClientDetails`: what the call client's `MediaPlatform` reports. */
export type AudioDeviceDetails = {
  /** `ios` or `android`. */
  osName: string;
  osVersion: string;
  architecture: string;
  /** Such as `iPhone16,1` or the Android `Build.MODEL`. */
  deviceName: string;
  deviceVersion: string;
};

export type AudioDeviceState = {
  /**
   * The thermal state by its name in the SFU's `AppleThermalState` or `AndroidThermalState`, such
   * as `NOMINAL` or `SEVERE`; empty when unknown.
   */
  thermalState: string;
  isLowPowerMode: boolean;
};

export interface Spec extends TurboModule {
  /**
   * Takes the audio session for a call: configures it, routes the audio, and on Android starts
   * the foreground service. Called before the microphone is opened. Rejects when the session
   * can't be had, such as during a phone call.
   */
  start(options?: AudioStartOptions): Promise<void>;
  /** Hands the audio session back. Safe to call when not started. */
  stop(): Promise<void>;
  /** Whether a call holds the audio session: between `start` and `stop`. */
  isActive(): boolean;
  /** Moves the call to the speaker, or back to where it was. */
  setSpeakerOn(on: boolean): void;
  currentRoute(): AudioRoute;

  deviceDetails(): AudioDeviceDetails;
  deviceState(): AudioDeviceState;

  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

// `get` rather than `getEnforcing`, so importing the package never throws in an app built without
// its native code: `./video` apps never call it.
export default TurboModuleRegistry.get<Spec>('StreamAgentsAudio');
