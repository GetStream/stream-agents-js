import { messageField } from '../message-field.js';
import type {
  AudioSource,
  FileSource,
  ImageSource,
  UIAction,
} from '../../session/responses/types.js';

/** The id of a message the controller holds, or undefined for one without. */
export function idOf(message: unknown): string | undefined {
  const id =
    typeof message === 'object' && message !== null
      ? (message as { id?: unknown }).id
      : undefined;
  return typeof id === 'string' && id ? id : undefined;
}

/**
 * An agent's reply that finished with nothing in it: no text, attachments or UI, and no longer
 * being written. One the router cut off has `interrupted`, which says so, and is not this.
 */
export function emptyReply(message: object): boolean {
  const attachments = messageField(message, 'attachments');
  return (
    messageField(message, 'ai_generated') === true &&
    messageField(message, 'generating') !== true &&
    messageField(message, 'interrupted') !== true &&
    !messageField(message, 'text') &&
    !messageField(message, 'ai_ui') &&
    !(Array.isArray(attachments) && attachments.length > 0)
  );
}

export async function imagesOf(
  attachments: readonly unknown[],
  read:
    ((attachments: readonly unknown[]) => Promise<ImageSource[]>) | undefined,
): Promise<ImageSource[]> {
  if (attachments.length === 0) {
    return [];
  }
  if (!read) {
    throw new Error("Sending photos needs agentChatTransport's images option");
  }
  return read(attachments);
}

export function uiActionOf(
  custom: Record<string, unknown> | undefined,
): UIAction | undefined {
  const action = custom?.['uiAction'];
  return typeof action === 'object' && action !== null && !Array.isArray(action)
    ? (action as UIAction)
    : undefined;
}

/** The voice note a request carries as `custom.audio`: an `AudioSource` with a URL. */
export function audioOf(
  custom: Record<string, unknown> | undefined,
): AudioSource | undefined {
  const audio = custom?.['audio'];
  const url =
    typeof audio === 'object' && audio !== null
      ? (audio as { url?: unknown }).url
      : undefined;
  return typeof url === 'string' && url ? { url } : undefined;
}

/** The files a request carries as `custom.files`: each `FileSource` with a URL. */
export function filesOf(
  custom: Record<string, unknown> | undefined,
): FileSource[] {
  const files = custom?.['files'];
  return Array.isArray(files)
    ? files.filter(
        (file: unknown): file is FileSource =>
          typeof file === 'object' &&
          file !== null &&
          typeof (file as { url?: unknown }).url === 'string' &&
          (file as { url: string }).url !== '',
      )
    : [];
}
