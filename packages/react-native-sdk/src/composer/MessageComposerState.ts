import {
  MessageComposerState as CoreMessageComposerState,
  type MessageComposerStateValue as CoreMessageComposerStateValue,
} from '@stream-io/stream-agents/react';

/** A photo, or another file, the person picked for their next question. */
export type ComposerAttachment = {
  readonly id: string;
  /** Where it is on the device, such as a `file://` URL, or a web URL. */
  readonly uri: string;
  /** Its name, such as the file's. */
  readonly name?: string | undefined;
  /** Its media type, such as `image/jpeg`. A photo from the pickers may have none. */
  readonly mimeType?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  /** Its size, in bytes. */
  readonly size?: number | undefined;
  /** Its bytes, in base64, read once it is picked so it can be sent inline. */
  readonly base64?: string | undefined;
  /**
   * Why it can't be sent yet: its bytes are still being read (`loading`), they couldn't be read
   * (`failed`), or the photo is no longer there to read (`expired`). None once it can be sent.
   */
  readonly status?: ComposerAttachmentStatus | undefined;
  /**
   * Why a `failed` file can never be sent: it is too large (`size`), or not one the agent can read
   * (`kind`). None where reading it again may work.
   */
  readonly refusal?: 'size' | 'kind' | undefined;
};

/** Why a picked attachment can't be sent yet. See `ComposerAttachment.status`. */
export type ComposerAttachmentStatus = 'loading' | 'failed' | 'expired';

/** What the person is writing: `MessageComposerState.getSnapshot()`. */
export type MessageComposerStateValue =
  CoreMessageComposerStateValue<ComposerAttachment>;

/**
 * What the person is writing in a `MessageComposer`: its text, the photos and files they picked, the
 * way to ask they chose, and the question they are editing. A composer makes its own unless handed
 * one, such as to fill it from outside or keep a draft across screens.
 */
export class MessageComposerState extends CoreMessageComposerState<ComposerAttachment> {
  readonly #focusListeners = new Set<() => void>();

  /** Puts the cursor in the composer showing it, which raises the keyboard, such as once a starter fills it. */
  focus(): void {
    this.#focusListeners.forEach((listener) => listener());
  }

  /** Called when `focus` is: how the composer showing it hears. Returns how to stop. */
  onFocus(listener: () => void): () => void {
    this.#focusListeners.add(listener);
    return () => {
      this.#focusListeners.delete(listener);
    };
  }
}
