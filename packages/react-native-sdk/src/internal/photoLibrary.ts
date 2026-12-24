type ExpoMediaLibrary = {
  /** Since Expo SDK 58. Before it, `Asset` is only a type. */
  Asset?: { create?: (uri: string) => Promise<unknown> };
  requestPermissionsAsync: (writeOnly?: boolean) => Promise<{
    granted: boolean;
  }>;
  saveToLibraryAsync?: (uri: string) => Promise<void>;
};
type CameraRoll = {
  saveAsset?: (
    uri: string,
    options: { type: 'photo' | 'video' },
  ) => Promise<unknown>;
};

let expo: ExpoMediaLibrary | undefined;
let community: CameraRoll | undefined;

try {
  community = require('@react-native-camera-roll/camera-roll').CameraRoll;
} catch {
  // `@react-native-camera-roll/camera-roll` is not installed.
}
try {
  expo = require('expo-media-library');
} catch {
  // `expo-media-library` is not installed.
}

const saveWithExpo = async (library: ExpoMediaLibrary, uri: string) => {
  const { granted } = await library.requestPermissionsAsync(true);
  if (!granted) throw new Error('The app may not save to the photo library.');
  if (library.Asset?.create) await library.Asset.create(uri);
  else await library.saveToLibraryAsync?.(uri);
};

/**
 * Saves the photo or the video at a `file://` URL to the device's photo library, with `expo-media-library` or
 * `@react-native-camera-roll/camera-roll`, whichever the app has; undefined when it has neither,
 * and nothing offers to save.
 */
export const savePhotoFile:
  ((uri: string, type: 'photo' | 'video') => Promise<void>) | undefined =
  community?.saveAsset
    ? async (uri, type) => {
        await community?.saveAsset?.(uri, { type });
      }
    : expo
      ? (uri) => saveWithExpo(expo as ExpoMediaLibrary, uri)
      : undefined;
