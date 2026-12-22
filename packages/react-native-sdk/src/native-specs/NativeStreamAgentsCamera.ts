import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/**
 * Codegen spec of the native module behind the camera of a voice call on
 * `@stream-io/stream-agents/voice`: the agent looks through it, and it is never sent on the call.
 * It runs outside WebRTC, on AVFoundation on iOS and Camera2 on Android, as Stream Agents
 * Android's `VoiceSession` does.
 *
 * - `start` opens the back camera, or the front one on a device with no back camera (the app has
 *   no choice), and resolves once it is on. While it is on, a frame is sampled every `every`
 *   milliseconds, upright, at most `longestSide` pixels on its longest side, encoded as a JPEG of
 *   `quality` (0 to 1), and the newest `keep` of them are kept natively. A start while it is on,
 *   or coming on, starts nothing again. It rejects with one of the codes below when the camera
 *   can't be had.
 * - `jpeg` hands a kept frame over as base64, as the agent asks for it; it rejects with
 *   `frame-gone` once the frame is no longer kept.
 * - `stop` turns the camera off and forgets every frame kept. Safe to call when off.
 * - `requestPermission` resolves `granted`, `denied`, or `undeclared` when the app did not
 *   declare the camera (`NSCameraUsageDescription`, Android's `CAMERA`): the config plugin's
 *   `camera: true`. iOS asks the person where they have not answered yet; Android only reads it,
 *   since JS asks with `PermissionsAndroid`.
 *
 * Events go through `addListener` / `removeListeners` and a `NativeEventEmitter`:
 *
 * - `cameraFrame`: `{ id: number, capturedAt: number }`, a frame kept, taken at `capturedAt`
 *   (Unix milliseconds).
 * - `cameraEnded`: `{ reason: string }`, the camera went off by itself and stays off: `background`
 *   when the app went to the background, else why it failed.
 *
 * Failure codes, of `start`'s rejection and `cameraEnded`'s reason: `no-camera`, `no-permission`,
 * `in-use`, `disabled`, `disconnected`, `error`.
 *
 * On iOS the module is compiled only into apps that opt into the camera, as dictation is: the App
 * Store asks every app whose binary reaches the camera for its usage description. Android always
 * has it, and the app's manifest says whether it may use it.
 */
export interface Spec extends TurboModule {
  requestPermission(): Promise<string>;
  start(
    every: number,
    longestSide: number,
    quality: number,
    keep: number,
  ): Promise<void>;
  stop(): void;
  jpeg(id: number): Promise<string>;

  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

// `get` rather than `getEnforcing`, so importing the package never throws in an app built without
// it: an iOS app that did not opt into the camera.
export default TurboModuleRegistry.get<Spec>('StreamAgentsCamera');
