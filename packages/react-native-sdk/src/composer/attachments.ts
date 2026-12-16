import type { ComposerAttachment } from './MessageComposerState';

export const MAX_ATTACHMENTS = 10;

export const attachmentNotice = (
  attachments: readonly ComposerAttachment[],
  full: boolean,
): 'expired' | 'failed' | 'loading' | 'full' | undefined => {
  const has = (status: ComposerAttachment['status']) =>
    attachments.some((attachment) => attachment.status === status);
  return has('expired')
    ? 'expired'
    : has('failed')
      ? 'failed'
      : has('loading')
        ? 'loading'
        : full
          ? 'full'
          : undefined;
};
