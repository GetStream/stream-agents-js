import { useRef } from 'react';

import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentSessionStateValue } from '../../agent-session/types.js';
import type { FileSource, ImageSource } from '../../session/responses/types.js';
import { useIsomorphicLayoutEffect } from '../internal/hooks.js';
import { isAnswering } from '../internal/status.js';
import type { MessageComposerState } from './state.js';

/** The part of a conversation's state a composer follows: whether the agent is answering. */
export const statusShown = ({ status }: AgentSessionStateValue) => ({ status });

/** What a composer's attachments are read as: photos for the model, and files for it to read. */
export type ComposerSources = {
  readonly images: ImageSource[];
  readonly files: FileSource[];
};

/**
 * What a `MessageComposer`'s send button and Enter do: ask what the person wrote, trimmed, with
 * the pictures `toImages` makes of the photos they picked (and, where it returns `files` too, the
 * files it reads) and the reasoning effort of the way to ask they chose; or, while they edit a
 * question, save the edit. Nothing is sent while `disabled`, while the agent answers (the send
 * button stops it meanwhile), or while the composer is blank.
 *
 * Photos are read before they are sent, so the draft stays, and no second send starts, until
 * then. What is taken out of the composer is only what was sent: what the person writes or picks
 * while the photos are read stays for their next question. Return one image, or one file, per
 * attachment. Failed or incomplete conversions preserve the entire draft for retry or removal,
 * and so does moving `state` to another conversation meanwhile: nothing is sent there unasked.
 */
export function useComposerSend<A extends { id: string }>(
  state: AgentSessionState,
  composer: MessageComposerState<A>,
  toImages: (
    attachments: readonly A[],
  ) => Promise<ImageSource[] | ComposerSources>,
  disabled = false,
): () => void {
  const active = useRef<{
    state: AgentSessionState;
    composer: MessageComposerState<A>;
    /** The conversation the photos being read are for, while they are. */
    converting: object | undefined;
  }>(undefined);
  useIsomorphicLayoutEffect(() => {
    if (disabled) return;
    active.current = { state, composer, converting: undefined };
    return () => {
      active.current = undefined;
    };
  }, [state, composer, disabled]);
  return () => {
    const owner = active.current;
    // The state and the composer stay the same as the state moves to another conversation.
    const { conversation } = state;
    if (
      disabled ||
      owner?.state !== state ||
      owner.composer !== composer ||
      owner.converting === conversation ||
      isAnswering(state.state.getLatestValue().status)
    ) {
      return;
    }
    const { attachments, editing, selectedChatOption, text } =
      composer.getSnapshot();
    // Dictation, Enter and custom controls can bypass the button's disabled state.
    if (
      attachments.some(
        (photo) =>
          'status' in photo &&
          (photo.status === 'loading' ||
            photo.status === 'failed' ||
            photo.status === 'expired'),
      )
    ) {
      return;
    }
    const trimmed = text.trim();
    if (editing) {
      if (trimmed) {
        composer.cancelEditing();
        editing.onSave(trimmed);
      }
      return;
    }
    if (!trimmed && !attachments.length) {
      return;
    }
    const reasoningEffort = selectedChatOption?.reasoningEffort;
    if (!attachments.length) {
      composer.clearAfterSending();
      state.createResponse(trimmed, { reasoningEffort });
      return;
    }
    owner.converting = conversation;
    const convert = async () => {
      let images: ImageSource[] = [];
      let files: FileSource[] = [];
      try {
        const read = await toImages(attachments);
        if (Array.isArray(read)) {
          images = read;
        } else {
          ({ files, images } = read);
        }
      } catch {
        // A custom uploader can throw synchronously or return a rejected promise.
      } finally {
        if (owner.converting === conversation) {
          owner.converting = undefined;
        }
      }
      if (
        active.current !== owner ||
        state.conversation !== conversation ||
        isAnswering(state.state.getLatestValue().status)
      ) {
        return;
      }
      const current = composer.getSnapshot();
      // Extra photos belong to the next draft. A removed or replaced one cancels this send.
      if (
        current.editing ||
        !attachments.every((photo) => current.attachments.includes(photo))
      ) {
        return;
      }
      const count = images.length + files.length;
      if (count !== attachments.length) {
        composer.conversionFailed(Math.max(1, attachments.length - count));
        return;
      }
      composer.clearSent({ attachments, text });
      state.createResponse(trimmed, { images, files, reasoningEffort });
    };
    void convert();
  };
}
