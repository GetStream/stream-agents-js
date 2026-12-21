import {
  MessageComposerState as CoreMessageComposerState,
  type MessageComposerStateValue as CoreMessageComposerStateValue,
} from '@stream-io/stream-agents/react';

/** Why a picked attachment can't be sent yet: a picture that couldn't be read. */
export type ComposerAttachmentStatus = 'failed';

/** A file the person picked for their next question. */
export type ComposerAttachment = {
  readonly id: string;
  readonly file: File;
  /** Why it can't be sent yet, which holds the question until it is removed. None once it can. */
  readonly status?: ComposerAttachmentStatus | undefined;
};

/** What the person is writing: `MessageComposerState.getSnapshot()`. */
export type MessageComposerStateValue =
  CoreMessageComposerStateValue<ComposerAttachment>;

/**
 * What the person is writing in a `MessageComposer`: its text, the files they picked and the way
 * to ask they chose. A composer makes its own unless handed one, such as to fill it from outside
 * or keep a draft across screens.
 */
export class MessageComposerState extends CoreMessageComposerState<ComposerAttachment> {
  readonly #focusListeners = new Set<() => void>();

  /** Adds the files the person picked. */
  addFiles(files: Iterable<File>): void {
    this.addAttachments([...files].map((file) => ({ file })));
  }

  /** Puts the caret at the end of the text in the composer showing it, such as once a starter fills it. */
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
