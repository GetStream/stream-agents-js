import type { MessageAttachment } from '../../agent-session/types.js';

/** A width and a height, in the view's units. */
export type MediaSize = { readonly width: number; readonly height: number };

/** The most a picture or a video of a message may take: the width and the height of its box. */
export type MediaBox = {
  readonly maxWidth: number;
  readonly maxHeight: number;
};

/**
 * The flattest and the tallest a picture is shown: one wider than 3:1 or taller than 1:3 is
 * cropped at its center to that.
 */
const WIDEST = 3;
const TALLEST = 1 / 3;

/**
 * Whether a message shows an attachment as a picture or a video in its row of media, above its
 * text, rather than as a file: a photo or a video with somewhere to load it from.
 */
export function isMediaAttachment(attachment: MessageAttachment): boolean {
  return (
    (attachment.kind === 'image' || attachment.kind === 'video') &&
    !!attachment.url
  );
}

/** A photo's or a video's width and height, when the attachment says them. */
export function mediaSizeOf(
  attachment: MessageAttachment,
): MediaSize | undefined {
  const { width, height } = attachment;
  return width && height && width > 0 && height > 0
    ? { width, height }
    : undefined;
}

/**
 * The size a picture or a video is shown at, alone in its message: its own aspect ratio, as large
 * as its box lets it, cropped at its center when it is wider than 3:1 or taller than 1:3. Without
 * a size of its own, as before it loads, it takes a square.
 *
 * For a 4:3 photo in a 280 by 320 box, 280 by 210; for a 9:16 video, 180 by 320; for a 4:1
 * banner, 280 by 93.
 */
export function fitMedia(
  natural: MediaSize | undefined,
  { maxWidth, maxHeight }: MediaBox,
): MediaSize {
  const ratio = natural
    ? Math.min(WIDEST, Math.max(TALLEST, natural.width / natural.height))
    : 1;
  const width = Math.min(maxWidth, maxHeight * ratio);
  return {
    width: Math.round(width),
    height: Math.round(Math.min(maxHeight, width / ratio)),
  };
}

/** Whether a picture of this size is cropped when shown alone: wider than 3:1 or taller than 1:3. */
export function isMediaCropped(natural: MediaSize | undefined): boolean {
  if (!natural) {
    return false;
  }
  const ratio = natural.width / natural.height;
  return ratio > WIDEST || ratio < TALLEST;
}

/** A length in seconds as a clock reads it: "0:15", "4:05", "1:02:03". */
export function formatMediaDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${minutes}:${rest}`;
}

/**
 * What a row of media holds, for its count: only photos, only videos, or both, as in "4 images",
 * "2 videos" or "4 items".
 */
export function mediaCountKind(
  attachments: readonly MessageAttachment[],
): 'images' | 'videos' | 'items' {
  const kinds = new Set(attachments.map(({ kind }) => kind));
  return kinds.size === 1 && kinds.has('image')
    ? 'images'
    : kinds.size === 1 && kinds.has('video')
      ? 'videos'
      : 'items';
}
