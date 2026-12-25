import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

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

  /**
   * A copy of the photo at `uri`, a web address, a data URI or a file, in the app's cache as
   * `name`: its `file://` URL. Rejects when the photo can't be read.
   */
  copyPhoto(uri: string, name: string): Promise<string>;

  /** Opens Android's share sheet on a copy `copyPhoto` made. On iOS, `Share` takes the copy. */
  sharePhoto(uri: string): Promise<void>;
}

export default TurboModuleRegistry.get<Spec>('StreamAgentsPhotos');
