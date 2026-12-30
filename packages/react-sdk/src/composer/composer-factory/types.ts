import type {
  ComposerInputParams as CoreComposerInputParams,
  ComposerInputTrailingParams as CoreComposerInputTrailingParams,
  TrailingComposerParams as CoreTrailingComposerParams,
} from '@stream-io/stream-agents/react';
import type { ComponentType, ReactNode } from 'react';
import type { ComposerPickerParams } from '../chat-options/MessageComposerPickerView.js';
import type { MessageComposerState } from '../MessageComposerState.js';

/** What the `LeadingComposerView` slot renders: the button before the text, which opens the picker. */
export type LeadingComposerParams = {
  /** Opens the picker, or the browser's file picker when photos are all it would offer. */
  readonly onTap: () => void;
  /** Whether the picker is open: its button then closes it, and shows so. */
  readonly expanded: boolean;
  /** Whether tapping opens the picker's menu, rather than the browser's file picker. */
  readonly opensMenu: boolean;
  readonly disabled: boolean;
};

/** What the `ComposerInputView` slot renders: the text, with what goes in and beside it. */
export type ComposerInputParams =
  CoreComposerInputParams<MessageComposerState> & {
    /**
     * What `LeadingComposerView` renders, with the picker it opens: the plus. Render it first, as
     * the default view does, or the composer has no plus.
     */
    readonly leading: ReactNode;
    /**
     * Starts voice mode, offered on the main button while there is nothing to send. Without it,
     * that button is a send button, which can't be pressed until there is something to send.
     */
    readonly onStartVoice?: (() => void) | undefined;
    /** Whether voice mode can't be started now: while a call of the conversation is up. */
    readonly isVoiceDisabled?: boolean | undefined;
  };

/** What the `ComposerInputTrailingView` slot renders: the controls at the end of the text. */
export type ComposerInputTrailingParams =
  CoreComposerInputTrailingParams<MessageComposerState> & {
    /** Starts dictation, where the browser can listen: undefined where it can't. */
    readonly onStartDictation?: (() => void) | undefined;
  };

/** What the `TrailingComposerView` slot renders: anything after the text. */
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
