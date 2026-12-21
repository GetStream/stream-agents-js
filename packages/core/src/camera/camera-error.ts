import { CallFailedError } from '../errors/index.js';

/**
 * Why a camera can't be had, or went off, by the code a platform names it with, so React Native
 * and the browser say the same:
 *
 * - `no-permission`: the camera was not allowed. Not "refused": a Permissions-Policy that keeps
 *   an iframe from the camera fails the same way as a person who said no.
 * - `no-camera`: the device has none, or none that fits.
 * - `in-use`: another app, or another tab, has it.
 * - `disabled`: a setting or a policy turned it off. A browser says more itself: it names HTTPS.
 * - `disconnected`: it went away while on, such as a webcam unplugged.
 * - anything else: `cause` itself when it is an `Error`, or a camera that failed.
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
      return failed('the camera was not allowed');
    case 'in-use':
      return failed('another app has the camera');
    case 'disabled':
      return failed(
        'the camera is turned off on this device, by a setting or a policy',
      );
    case 'disconnected':
      return failed('the camera went away');
    default:
      return cause instanceof Error ? cause : failed('the camera failed');
  }
};
