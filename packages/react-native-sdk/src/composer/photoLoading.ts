import {
  LONGEST_PHOTO_SIDE,
  PHOTO_QUALITY,
} from '@stream-io/stream-agents/react';
import { Image } from 'react-native';

import NativeStreamAgentsPhotos from '../native-specs/NativeStreamAgentsPhotos';
import type {
  ComposerAttachment,
  ComposerAttachmentStatus,
} from './MessageComposerState';

/** Why a picked photo's bytes couldn't be read. */
export type PhotoReadFailure = Exclude<ComposerAttachmentStatus, 'loading'>;

/**
 * Why reading the photo at `uri` failed: `expired` when the photo itself can't be opened any more,
 * because it was deleted or the app lost access to it, and `failed` when it is still there.
 */
export const photoReadFailure = (uri: string): Promise<PhotoReadFailure> =>
  new Promise((resolve) => {
    Image.getSize(
      uri,
      () => resolve('failed'),
      () => resolve('expired'),
    );
  });

const unreadable = (uri: string) =>
  new Error(`the photo at ${uri} could not be read`);

/** A photo's bytes, in base64, and their type when it differs from the photo's own. */
export type PhotoBytes = {
  readonly base64: string;
  readonly mimeType?: string | undefined;
};

const readBytes = (uri: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.responseType = 'blob';
    request.onerror = () => reject(unreadable(uri));
    request.onload = () => {
      const blob = request.response as Blob | null;
      if (!blob?.size) {
        reject(unreadable(uri));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const { result } = reader;
        if (typeof result === 'string' && result.includes(',')) {
          resolve(result.slice(result.indexOf(',') + 1));
        } else {
          reject(unreadable(uri));
        }
      };
      reader.onerror = () => reject(unreadable(uri));
      reader.readAsDataURL(blob);
    };
    request.open('GET', uri);
    request.send();
  });

/**
 * A photo on the device, such as at a `file://` or `content://` URL, ready to send: shrunk to a
 * JPEG of at most 1280 pixels a side at a quality of 0.7 by the package's native module, or its
 * bytes as they are in an app built without it.
 */
export const readPhoto = (uri: string): Promise<PhotoBytes> =>
  NativeStreamAgentsPhotos && /^(file|content):/i.test(uri)
    ? NativeStreamAgentsPhotos.shrinkPhoto(
        uri,
        LONGEST_PHOTO_SIDE,
        PHOTO_QUALITY,
      ).then((base64) => ({ base64, mimeType: 'image/jpeg' }))
    : readBytes(uri).then((base64) => ({ base64 }));

type AttachmentUpdater = {
  readonly updateAttachment: (
    id: string,
    change: Partial<Omit<ComposerAttachment, 'id'>>,
  ) => void;
};

/**
 * Reads the bytes of each photo, `loading` until they are in: then it can be sent, or it is
 * `failed` or `expired`. A photo at a web URL is sent by its URL, so it is not read.
 */
export const loadPhotos = (
  composer: AttachmentUpdater,
  attachments: readonly ComposerAttachment[],
  read: (uri: string) => Promise<PhotoBytes> = readPhoto,
): void => {
  attachments.forEach(({ id, uri }) => {
    if (/^https?:\/\//i.test(uri)) {
      composer.updateAttachment(id, { status: undefined });
      return;
    }
    composer.updateAttachment(id, { status: 'loading' });
    read(uri).then(
      ({ base64, mimeType }) =>
        composer.updateAttachment(id, {
          base64,
          ...(mimeType ? { mimeType } : {}),
          status: undefined,
        }),
      () =>
        photoReadFailure(uri).then((status) =>
          composer.updateAttachment(id, { status }),
        ),
    );
  });
};
