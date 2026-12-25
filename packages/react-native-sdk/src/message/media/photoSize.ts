import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { type MediaSize, mediaSizeOf } from '@stream-io/stream-agents/react';
import { useMemo, useState } from 'react';
import type { ImageLoadEvent } from 'react-native';

const JPEG_URI = /^data:image\/jpe?g;base64,/i;

/** How much of a photo is read for its size, in base64: its first 12 KB. */
const HEADER = 16 * 1024;

const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const bytesOf = (base64: string) => {
  const bytes: number[] = [];
  let bits = 0;
  let held = 0;
  for (const char of base64) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) break;
    held = ((held << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xff);
    }
  }
  return bytes;
};

/** The size of a JPEG held in a data URI, from its frame header. */
export const jpegSizeOf = (uri: string): MediaSize | undefined => {
  const prefix = JPEG_URI.exec(uri.slice(0, 32))?.[0];
  if (!prefix) return undefined;
  const bytes = bytesOf(uri.slice(prefix.length, prefix.length + HEADER));
  const wordAt = (at: number) => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
  let at = 2;
  while (at + 8 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      const height = wordAt(at + 5);
      const width = wordAt(at + 7);
      return width && height ? { width, height } : undefined;
    }
    at += 2 + wordAt(at + 2);
  }
  return undefined;
};

/** The sizes of photos and videos that came without one, by their web address, once loaded. */
const measuredSizes = new Map<string, MediaSize>();

const sizeOf = (photo: MessageAttachment) =>
  mediaSizeOf(photo) ??
  (photo.url
    ? (measuredSizes.get(photo.url) ?? jpegSizeOf(photo.url))
    : undefined);

/** A photo's or a video's size, when it is known before it loads or once it has, and what measures it. */
export const usePhotoSize = (photo: MessageAttachment) => {
  const [measured, setMeasured] = useState<MediaSize>();
  const known = useMemo(() => sizeOf(photo), [photo]);
  const { url } = photo;
  const measure = known
    ? undefined
    : ({ height, width }: MediaSize) => {
        if (!url || !(width > 0 && height > 0)) return;
        if (!url.startsWith('data:')) measuredSizes.set(url, { height, width });
        setMeasured({ height, width });
      };
  const onLoad =
    measure &&
    (({ nativeEvent }: ImageLoadEvent) => measure(nativeEvent.source));
  return { measure, onLoad, size: known ?? measured };
};
