import type {
  ComposerInputParams as CoreComposerInputParams,
  ComposerInputTrailingParams as CoreComposerInputTrailingParams,
  TrailingComposerParams as CoreTrailingComposerParams,
} from '@stream-io/stream-agents/react';
import type { ComponentType, ReactNode } from 'react';
import type { ComposerPickerParams } from '../chat-options/MessageComposerPickerView';
import type { MessageComposerState } from '../MessageComposerState';

/** What the `LeadingComposerView` slot renders: the plus, which opens the attach menu. */
export type LeadingComposerParams = {
  /** Opens the attach menu, or closes it while it is open. */
  readonly onTap: () => void;
  /** Whether the attach menu is open: the button then closes it, and shows so. */
  readonly expanded: boolean;
  /** Whether tapping opens a menu. */
  readonly opensMenu: boolean;
  readonly disabled: boolean;
};

/**
 * What the `ComposerInputView` slot renders: what goes in the pill while the person isn't
 * dictating. One line while it is empty and not focused, with `leading` before the text and the
 * buttons after it; else the photos and the text, with the buttons in a row under them.
 */
export type ComposerInputParams =
  CoreComposerInputParams<MessageComposerState> & {
    /** What `LeadingComposerView` renders: the plus. */
    readonly leading: ReactNode;
    /**
     * Starts voice mode, offered on the main button while there is nothing to send. Without it,
     * that button is a send button, which can't be pressed until there is something to send.
     */
    readonly onStartVoice?: (() => void) | undefined;
    /**
     * Reads a photo or file that failed again, or opens the library again for a photo that is no
     * longer there to read.
     */
    readonly onRetryAttachment?: ((id: string) => void) | undefined;
  };

/** What the `ComposerInputTrailingView` slot renders: the controls before the main button, such as dictation. */
export type ComposerInputTrailingParams =
  CoreComposerInputTrailingParams<MessageComposerState> & {
    /** Starts dictation, where the app has the native dictation module: undefined where it hasn't. */
    readonly onStartDictation?: (() => void) | undefined;
  };

/** What the `TrailingComposerView` slot renders: anything after the pill. */
export type TrailingComposerParams =
  CoreTrailingComposerParams<MessageComposerState>;

/**
 * The views of a `MessageComposer`, one per slot: the counterpart of iOS's
 * `MessageComposerFactory`. Pass the slots to change as `composerFactory`; the rest are
 * `DefaultMessageComposerFactory`'s.
 */
export type MessageComposerFactory = {
  readonly LeadingComposerView: ComponentType<LeadingComposerParams>;
  readonly ComposerInputView: ComponentType<ComposerInputParams>;
  readonly ComposerInputTrailingView: ComponentType<ComposerInputTrailingParams>;
  readonly TrailingComposerView: ComponentType<TrailingComposerParams>;
  readonly ComposerPickerView: ComponentType<ComposerPickerParams>;
};
