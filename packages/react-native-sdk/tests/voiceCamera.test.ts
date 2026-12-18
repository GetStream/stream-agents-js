import {
  CallFailedError,
  CameraFrames,
  ConfigurationError,
} from '@stream-io/stream-agents';
import type { MediaPlatform } from '@stream-io/stream-agents/voice';
import { DeviceEventEmitter, PermissionsAndroid, Platform } from 'react-native';

import { nativeCamera, SPARE_FRAMES } from '../src/voice/camera';

type Native = {
  requestPermission: jest.Mock;
  start: jest.Mock;
  stop: jest.Mock;
  jpeg: jest.Mock;
  addListener: jest.Mock;
  removeListeners: jest.Mock;
};

/** `StreamAgentsCamera` as the native side has it, where the person gave the camera `status`. */
const native = (status = 'granted'): Native => ({
  requestPermission: jest.fn().mockResolvedValue(status),
  start: jest.fn().mockResolvedValue(undefined),
  stop: jest.fn(),
  jpeg: jest.fn().mockResolvedValue('AAAA'),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
});

const camera = (module: Native) => nativeCamera(module as never)!;

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the camera of the React Native platform', () => {
  it('is left out where the native module is not built in', () => {
    expect(nativeCamera(null)).toBeUndefined();
  });

  it('turns the camera on sampling as CameraFrames says, and hands frames over by id', async () => {
    const module = native();
    const onFrame = jest.fn();
    await camera(module).start(onFrame, jest.fn());

    expect(module.start).toHaveBeenCalledWith(
      CameraFrames.every,
      CameraFrames.longestSide,
      CameraFrames.quality,
      CameraFrames.keep + SPARE_FRAMES,
    );
    DeviceEventEmitter.emit('cameraFrame', { id: 3, capturedAt: 1_000 });
    expect(onFrame).toHaveBeenCalledWith({ id: 3, capturedAt: 1_000 });
    await expect(camera(module).jpeg(3)).resolves.toBe('AAAA');
    expect(module.jpeg).toHaveBeenCalledWith(3);
  });

  it('tells nothing more once turned off', async () => {
    const module = native();
    const onFrame = jest.fn();
    const onEnded = jest.fn();
    const shown = camera(module);
    await shown.start(onFrame, onEnded);
    shown.stop();

    DeviceEventEmitter.emit('cameraFrame', { id: 1, capturedAt: 1 });
    DeviceEventEmitter.emit('cameraEnded', { reason: 'error' });
    expect(module.stop).toHaveBeenCalled();
    expect(onFrame).not.toHaveBeenCalled();
    expect(onEnded).not.toHaveBeenCalled();
  });

  it('says the background is no failure, and a failure is', async () => {
    const module = native();
    const onEnded = jest.fn();
    const shown = camera(module);
    await shown.start(jest.fn(), onEnded);
    DeviceEventEmitter.emit('cameraEnded', { reason: 'background' });
    expect(onEnded).toHaveBeenLastCalledWith(undefined);

    await shown.start(jest.fn(), onEnded);
    DeviceEventEmitter.emit('cameraEnded', { reason: 'in-use' });
    const failure = onEnded.mock.lastCall?.[0];
    expect(failure).toBeInstanceOf(CallFailedError);
    expect(String(failure)).toMatch(/another app has the camera/);
    // Told once: it stays off until turned on again.
    DeviceEventEmitter.emit('cameraEnded', { reason: 'error' });
    expect(onEnded).toHaveBeenCalledTimes(2);
  });

  it('says how to opt in where the app declared no camera, and opens none', async () => {
    const module = native('undeclared');
    const starting = camera(module).start(jest.fn(), jest.fn());
    await expect(starting).rejects.toBeInstanceOf(ConfigurationError);
    await expect(starting).rejects.toThrow(/camera: true/);
    expect(module.start).not.toHaveBeenCalled();
  });

  it('opens no camera the person refused on iOS', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const module = native('denied');
    await expect(camera(module).start(jest.fn(), jest.fn())).rejects.toThrow(
      /camera permission was not given/,
    );
    expect(module.start).not.toHaveBeenCalled();
  });

  it('asks for the camera on Android, and opens it once allowed', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const asked = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    const module = native('denied');
    await camera(module).start(jest.fn(), jest.fn());

    expect(asked).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.CAMERA);
    expect(module.start).toHaveBeenCalled();
  });

  it('opens no camera refused on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const module = native('denied');
    await expect(camera(module).start(jest.fn(), jest.fn())).rejects.toThrow(
      /camera permission was not given/,
    );
    expect(module.start).not.toHaveBeenCalled();
  });

  it('says why the camera could not start, and listens to nothing after', async () => {
    const module = native();
    module.start.mockRejectedValue(
      Object.assign(new Error('native'), { code: 'no-camera' }),
    );
    const onFrame = jest.fn();
    await expect(camera(module).start(onFrame, jest.fn())).rejects.toThrow(
      /no camera to look through/,
    );
    DeviceEventEmitter.emit('cameraFrame', { id: 1, capturedAt: 1 });
    expect(onFrame).not.toHaveBeenCalled();
  });
});

describe('the platform voice registers', () => {
  const platformWith = (module: Native | null): MediaPlatform => {
    let platform: MediaPlatform | undefined;
    jest.isolateModules(() => {
      jest.doMock('../src/native-specs/NativeStreamAgentsCamera', () => ({
        __esModule: true,
        default: module,
      }));
      platform = require('../src/voice/platform').reactNativeMediaPlatform;
    });
    return platform!;
  };

  it('offers the camera where the app has the native module', () => {
    expect(platformWith(native()).camera).toBeDefined();
  });

  it('offers no camera where it does not, such as an iOS app that did not opt in', () => {
    expect(platformWith(null).camera).toBeUndefined();
  });
});
