import { useRef } from 'react';

import type { AgentSessionState } from '../../agent-session/state.js';
import type { AgentSessionStateValue } from '../../agent-session/types.js';
import type { ImageSource } from '../../session/responses/types.js';
import { useIsomorphicLayoutEffect } from '../internal/hooks.js';
import { isAnswering } from '../internal/status.js';
import type { MessageComposerState } from './state.js';

/** The part of a conversation's state a composer follows: whether the agent is answering. */
export const statusShown = ({ status }: AgentSessionStateValue) => ({ status });

/**
 * What a `MessageComposer`'s send button and Enter do: ask what the person wrote, trimmed, with
 * the pictures `toImages` makes of the photos they picked and the reasoning effort of the way to
 * ask they chose; or, while they edit a question, save the edit. Nothing is sent while `disabled`,
 * while the agent answers (the send button stops it meanwhile), or while the composer is blank.
 *
 * Photos are read before they are sent, so the draft stays, and no second send starts, until
 * then. What is taken out of the composer is only what was sent: what the person writes or picks
 * while the photos are read stays for their next question. Return one image per attachment.
 * Failed or incomplete conversions preserve the entire draft for retry or removal.
 */
export function useComposerSend<A extends { id: string }>(
  state: AgentSessionState,
  composer: MessageComposerState<A>,
  toImages: (attachments: readonly A[]) => Promise<ImageSource[]>,
  disabled = false,
): () => void {
  const active = useRef<{
    state: AgentSessionState;
    composer: MessageComposerState<A>;
    converting: boolean;
  }>(undefined);
  useIsomorphicLayoutEffect(() => {
    if (disabled) return;
    active.current = { state, composer, converting: false };
    return () => {
      active.current = undefined;
    };
  }, [state, composer, disabled]);
  return () => {
    const owner = active.current;
    if (
      disabled ||
      owner?.state !== state ||
      owner.composer !== composer ||
      owner.converting ||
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
    owner.converting = true;
    const convert = async () => {
      let images: ImageSource[];
      try {
        images = await toImages(attachments);
      } catch {
        // A custom uploader can throw synchronously or return a rejected promise.
        images = [];
      } finally {
        owner.converting = false;
      }
      if (
        active.current !== owner ||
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
      if (images.length !== attachments.length) {
        composer.conversionFailed(
          Math.max(1, attachments.length - images.length),
        );
        return;
      }
      composer.clearSent({ attachments, text });
      state.createResponse(trimmed, { images, reasoningEffort });
    };
    void convert();
  };
}
