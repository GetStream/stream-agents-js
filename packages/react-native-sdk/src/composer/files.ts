import type { FileSource } from '@stream-io/stream-agents';
import {
  type ComposerSources,
  isImageAttachment,
} from '@stream-io/stream-agents/react';

import type { ComposerAttachment } from './MessageComposerState';
import { photoSources } from './photos';

/** The most a file may weigh, in megabytes: what the router takes of one in a data URI. */
export const MAX_FILE_MEGABYTES = 8;

export const isTooLarge = (bytes: number) =>
  bytes > MAX_FILE_MEGABYTES * 1024 * 1024;

/** The files the router reads for the agent, by media type. */
export const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

// An attachment without a type is a photo, as the pickers give them.
export const isPhoto = ({ mimeType }: Pick<ComposerAttachment, 'mimeType'>) =>
  isImageAttachment(mimeType);

/** Why a file can't go with a question: too large, or not one the agent can read. */
export const refusalOf = ({
  mimeType,
  name,
  size,
}: Pick<
  ComposerAttachment,
  'mimeType' | 'name' | 'size'
>): ComposerAttachment['refusal'] =>
  // By its name too: a file provider may not know a document's type.
  !DOCUMENT_TYPES.includes(mimeType ?? '') &&
  !/\.(pdf|docx?)$/i.test(name ?? '')
    ? 'kind'
    : size !== undefined && isTooLarge(size)
      ? 'size'
      : undefined;

const fileSource = ({
  base64,
  mimeType,
  name,
  uri,
}: ComposerAttachment): FileSource | undefined => {
  const url = base64
    ? `data:${mimeType ?? 'application/octet-stream'};base64,${base64}`
    : /^https?:\/\//i.test(uri)
      ? uri
      : undefined;
  return url ? { url, ...(name ? { name } : {}) } : undefined;
};

/** Each photo and file ready to ask with. One whose bytes weren't read is left out. */
export const attachmentSources = async (
  attachments: readonly ComposerAttachment[],
): Promise<ComposerSources> => ({
  images: await photoSources(attachments.filter(isPhoto)),
  files: attachments
    .filter((attachment) => !isPhoto(attachment))
    .map(fileSource)
    .filter((source): source is FileSource => source !== undefined),
});
