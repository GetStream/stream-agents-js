import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { Platform, Share } from 'react-native';

import { savePhotoFile } from '../../internal/photoLibrary';
import NativeStreamAgentsPhotos from '../../native-specs/NativeStreamAgentsPhotos';

const EXTENSION = /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i;

/** What a photo's file is called once it leaves the app, with the extension others tell it by. */
export const fileNameOf = (
  { mimeType, url = '' }: MessageAttachment,
  name: string,
) => {
  const base = name.replace(/[\\/:*?"<>|\0]/g, '-');
  if (EXTENSION.test(base)) return base;
  const type = mimeType ?? /^data:([^;,]+)/.exec(url)?.[1];
  const subtype = type?.startsWith('image/') ? type.slice(6) : undefined;
  const extension =
    subtype?.replace('jpeg', 'jpg') ??
    EXTENSION.exec(
      url.startsWith('data:') ? '' : (url.split(/[?#]/)[0] ?? ''),
    )?.[1] ??
    'jpg';
  return `${base}.${extension}`;
};

const photos = NativeStreamAgentsPhotos?.copyPhoto
  ? NativeStreamAgentsPhotos
  : undefined;

const copyOf = (photo: MessageAttachment, name: string) =>
  photos && photo.url
    ? photos.copyPhoto(photo.url, fileNameOf(photo, name))
    : Promise.reject(new Error('The photo has nowhere to be read from.'));

type PhotoAction = (photo: MessageAttachment, name: string) => Promise<void>;

/** Opens the system's share sheet on the photo; undefined where the native module is missing. */
export const sharePhoto: PhotoAction | undefined = photos
  ? async (photo, name) => {
      const uri = await copyOf(photo, name);
      if (Platform.OS === 'android') await photos.sharePhoto(uri);
      else await Share.share({ url: uri });
    }
  : undefined;

/** Saves the photo to the device; undefined where the app has nothing to save it with. */
export const savePhoto: PhotoAction | undefined =
  photos && savePhotoFile
    ? async (photo, name) => savePhotoFile?.(await copyOf(photo, name))
    : undefined;
