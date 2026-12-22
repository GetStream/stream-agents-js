import type {
  AgentSessionResponseOptions,
  MessageAttachment,
} from './types.js';

/** What goes with a question beside its text, as its message shows it. */
export function sentAttachments({
  audio,
  files,
  images,
}: Pick<
  AgentSessionResponseOptions,
  'audio' | 'files' | 'images'
>): MessageAttachment[] {
  const shown = (
    kind: MessageAttachment['kind'],
    { name, url }: { readonly name?: string; readonly url: string },
  ): MessageAttachment =>
    Object.freeze({
      kind,
      url,
      name,
      size: undefined,
      mimeType: undefined,
      extraData: {},
    });
  return [
    ...(images ?? []).map(({ url }) => shown('image', { url })),
    ...(audio ? [shown('audio', { url: audio.url })] : []),
    ...(files ?? []).map((file) => shown('file', file)),
  ];
}
