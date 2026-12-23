import {
  LONGEST_PHOTO_SIDE,
  PHOTO_QUALITY,
} from '@stream-io/stream-agents/react';
import { Image, Platform } from 'react-native';

import NativeStreamAgentsPhotos from '../native-specs/NativeStreamAgentsPhotos';
import type {
  ComposerAttachment,
  ComposerAttachmentStatus,
} from './MessageComposerState';

export type PhotoReadFailure = Exclude<ComposerAttachmentStatus, 'loading'>;

/** `expired` when the photo can't be opened any more, `failed` when it is still there. */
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

/** iOS counts JPEG quality on its own scale, where the shared one makes files twice the size. */
const JPEG_QUALITY = Platform.OS === 'ios' ? 0.45 : PHOTO_QUALITY;

/** A local photo shrunk to a JPEG natively, or its original bytes in an app built without the module. */
export const readPhoto = (uri: string): Promise<PhotoBytes> =>
  NativeStreamAgentsPhotos && /^(file|content):/i.test(uri)
    ? NativeStreamAgentsPhotos.shrinkPhoto(
        uri,
        LONGEST_PHOTO_SIDE,
        JPEG_QUALITY,
      ).then((base64) => ({ base64, mimeType: 'image/jpeg' }))
    : readBytes(uri).then((base64) => ({ base64 }));

type AttachmentUpdater = {
  readonly updateAttachment: (
    id: string,
    change: Partial<Omit<ComposerAttachment, 'id'>>,
  ) => void;
};

/** Reads each local photo's bytes, marking it `loading` until it can be sent, `failed` or `expired`. */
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
