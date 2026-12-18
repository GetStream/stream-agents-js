import {
  CallFailedError,
  CameraFrames,
  ConfigurationError,
} from '@stream-io/stream-agents';
import type {
  MediaCamera,
  MediaCameraFrame,
} from '@stream-io/stream-agents/voice';
import {
  type EmitterSubscription,
  NativeEventEmitter,
  PermissionsAndroid,
  Platform,
} from 'react-native';

import type { Spec } from '../native-specs/NativeStreamAgentsCamera';

/** What a camera the app did not opt into fails with, saying how to. */
/**
 * How many frames past `CameraFrames.keep` the device keeps. JS picks frames by id and loads each
 * one after, while the device goes on sampling: these cover two seconds of that, so a frame JS
 * picked is still there to load.
 */
export const SPARE_FRAMES = 4;

const notOptedIn = (): ConfigurationError =>
  new ConfigurationError(
    'the camera was not opted into: set camera: true in the config plugin of ' +
      '@stream-io/stream-agents-react-native (or declare NSCameraUsageDescription and CAMERA, as ' +
      'its README says), and build the app again',
  );

/**
 * Why the camera can't be had, or went off, from `StreamAgentsCamera`'s failure code: one of
 * `no-camera`, `no-permission`, `in-use`, `disabled`, `disconnected` or `error`.
 */
export const cameraError = (code: unknown, cause?: unknown): Error => {
  const failed = (message: string) =>
    new CallFailedError(
      cause === undefined ? new Error(message) : new Error(message, { cause }),
    );
  switch (code) {
    case 'no-camera':
      return failed('this device has no camera to look through');
    case 'no-permission':
      return failed('the camera permission was not given');
    case 'in-use':
      return failed('another app has the camera');
    case 'disabled':
      return failed('a device policy turned the camera off');
    case 'disconnected':
      return failed('the camera went away');
    default:
      return cause instanceof Error ? cause : failed('the camera failed');
  }
};

/**
 * Asks for the camera where the person has not answered yet: iOS asks natively, Android with
 * `PermissionsAndroid`. Rejects when it is refused, or was never declared.
 */
const permitted = async (native: Spec): Promise<void> => {
  const status = await native.requestPermission();
  if (status === 'granted') {
    return;
  }
  if (status === 'undeclared') {
    throw notOptedIn();
  }
  if (
    Platform.OS === 'android' &&
    (await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.CAMERA,
    )) === PermissionsAndroid.RESULTS.GRANTED
  ) {
    return;
  }
  throw cameraError('no-permission');
};

/**
 * The camera of this package's `MediaPlatform`, on `StreamAgentsCamera`: what the agent looks
 * through on a voice call, never sent on the call. Undefined where the module is not built in,
 * such as an iOS app that did not opt into the camera; turning the camera on then says how to.
 *
 * It samples as `CameraFrames` says: a frame every half second, at most 1024 pixels on its
 * longest side, JPEG quality 0.7, the newest eight kept natively (with a few spare) and handed
 * over as the agent asks for each.
 */
export const nativeCamera = (
  native: Spec | null | undefined,
): MediaCamera | undefined => {
  if (!native) {
    return undefined;
  }
  const events = new NativeEventEmitter<{
    cameraFrame: [MediaCameraFrame];
    cameraEnded: [{ readonly reason: string }];
  }>(Platform.OS === 'ios' ? (native as never) : undefined);
  let listening: EmitterSubscription[] = [];
  const unlisten = () => {
    for (const each of listening.splice(0)) {
      each.remove();
    }
  };

  return {
    start: async (
      onFrame: (frame: MediaCameraFrame) => void,
      onEnded: (failure?: unknown) => void,
    ): Promise<void> => {
      await permitted(native);
      unlisten();
      listening = [
        events.addListener('cameraFrame', (frame) =>
          onFrame({ id: frame.id, capturedAt: frame.capturedAt }),
        ),
        events.addListener('cameraEnded', ({ reason }) => {
          unlisten();
          // Gone to the background is no failure: it comes back off.
          onEnded(reason === 'background' ? undefined : cameraError(reason));
        }),
      ];
      try {
        await native.start(
          CameraFrames.every,
          CameraFrames.longestSide,
          CameraFrames.quality,
          CameraFrames.keep + SPARE_FRAMES,
        );
      } catch (error) {
        unlisten();
        throw cameraError((error as { code?: unknown } | null)?.code, error);
      }
    },
    stop: () => {
      unlisten();
      native.stop();
    },
    jpeg: (id) => native.jpeg(id),
  };
};
