import type { FileSource } from '@stream-io/stream-agents';
import type { ComposerSources } from '@stream-io/stream-agents/react';

import { photoSources } from './photos.js';

/**
 * What the composer takes: pictures, and the files the router reads for the agent, a PDF or a
 * Word document. A page has nowhere public to put a file, so it goes inline, as a data URI.
 */

/** The most a file may weigh, in megabytes: what the router takes of one in a data URI. */
export const MAX_FILE_MEGABYTES = 8;

const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const DOCUMENT_EXTENSIONS = ['.pdf', '.doc', '.docx'];

/** The browser's file picker, for pictures. */
export const PICTURES = 'image/*';
/** The browser's file picker, for the files the agent can read. */
export const DOCUMENTS = [...DOCUMENT_TYPES, ...DOCUMENT_EXTENSIONS].join(',');

export const isPicture = (file: File) => file.type.startsWith('image/');

// By its name too: a system without Word may not know a document's type.
const isDocument = (file: File) =>
  DOCUMENT_TYPES.includes(file.type) ||
  DOCUMENT_EXTENSIONS.some((extension) =>
    file.name.toLowerCase().endsWith(extension),
  );

/** Why a file was left out: too many, a second file, too large, or of a kind nobody here reads. */
export type Refusal =
  | { readonly reason: 'count' | 'file' | 'kind' }
  | { readonly reason: 'size'; readonly name: string };

/** Those of `picked` that fit beside `attached`, and why the first left out was. */
export const fitting = (
  picked: Iterable<File>,
  attached: readonly File[],
  {
    enableFiles,
    maxAttachments = Infinity,
  }: {
    readonly enableFiles: boolean;
    readonly maxAttachments?: number | undefined;
  },
): { readonly files: File[]; readonly refusal: Refusal | undefined } => {
  const files: File[] = [];
  let refusal: Refusal | undefined;
  const refusalOf = (file: File): Refusal | undefined => {
    if (!isPicture(file)) {
      if (!enableFiles || !isDocument(file)) {
        return { reason: 'kind' };
      }
      if (file.size > MAX_FILE_MEGABYTES * 1024 * 1024) {
        return { reason: 'size', name: file.name };
      }
      // The router reads one per question.
      if (![...attached, ...files].every(isPicture)) {
        return { reason: 'file' };
      }
    }
    return attached.length + files.length >= maxAttachments
      ? { reason: 'count' }
      : undefined;
  };
  for (const file of picked) {
    const refused = refusalOf(file);
    if (refused) {
      refusal ??= refused;
    } else {
      files.push(file);
    }
  }
  return { files, refusal };
};

const documentSource = (file: File) =>
  new Promise<FileSource>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({ url: String(reader.result), name: file.name });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Each file ready to ask with. One that can't be read is left out. */
export const attachmentSources = async (
  files: readonly File[],
): Promise<ComposerSources> => {
  const [images, documents] = await Promise.all([
    photoSources(files.filter(isPicture)),
    Promise.allSettled(
      files.filter((file) => !isPicture(file)).map(documentSource),
    ),
  ]);
  return {
    images,
    files: documents.flatMap((read) =>
      read.status === 'fulfilled' ? [read.value] : [],
    ),
  };
};
