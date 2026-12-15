import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

/** Codegen spec of the native module that shrinks the photos picked in the composer. */
export interface Spec extends TurboModule {
  /**
   * The photo at `uri`, a `file://` URL or, on Android, a `content://` one, as a JPEG in base64:
   * turned upright, at most `longestSide` pixels on its longer side, at `quality` (0 to 1), with
   * transparent areas painted white and no metadata. Rejects when the photo can't be read.
   */
  shrinkPhoto(
    uri: string,
    longestSide: number,
    quality: number,
  ): Promise<string>;
}

// `get` rather than `getEnforcing`, so importing the package never throws in an app built without
// its native code, such as one that has not rebuilt since installing it.
export default TurboModuleRegistry.get<Spec>('StreamAgentsPhotos');
