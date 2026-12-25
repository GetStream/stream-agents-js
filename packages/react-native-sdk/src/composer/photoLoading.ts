import {
  LONGEST_PHOTO_SIDE,
  PHOTO_QUALITY,
} from '@stream-io/stream-agents/react';
import { Image, Platform } from 'react-native';

import NativeStreamAgentsPhotos from '../native-specs/NativeStreamAgentsPhotos';
import { isPhoto, isTooLarge } from './files';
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
  new Error(`the file at ${uri} could not be read`);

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

/**
 * Reads the bytes of each local photo and file, marking it `loading` until it can be sent,
 * `failed` or `expired`. A file refused already is left as it is. `onFailure` is told of each that
 * couldn't be added.
 */
export const loadAttachments = (
  composer: AttachmentUpdater,
  attachments: readonly ComposerAttachment[],
  onFailure?: () => void,
): void => {
  attachments.forEach((attachment) => {
    const { id, refusal, uri } = attachment;
    if (refusal) {
      onFailure?.();
      return;
    }
    if (/^https?:\/\//i.test(uri)) {
      composer.updateAttachment(id, { status: undefined });
      return;
    }
    composer.updateAttachment(id, { status: 'loading' });
    const photo = isPhoto(attachment);
    const read: Promise<PhotoBytes> = photo
      ? readPhoto(uri)
      : readBytes(uri).then((base64) => ({ base64 }));
    read
      .then(
        ({ base64, mimeType }): Partial<ComposerAttachment> =>
          // A file provider may not say how large a file is before it is read.
          !photo && isTooLarge((base64.length * 3) / 4)
            ? { refusal: 'size', status: 'failed' }
            : {
                base64,
                ...(mimeType ? { mimeType } : {}),
                status: undefined,
              },
        async () => ({
          status: photo ? await photoReadFailure(uri) : 'failed',
        }),
      )
      .then((change) => {
        composer.updateAttachment(id, change);
        if (change.status) {
          onFailure?.();
        }
      });
  });
};
