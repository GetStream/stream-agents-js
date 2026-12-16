import {
  type ComposerPickerParams,
  MessageComposerPickerView,
} from '../chat-options/MessageComposerPickerView.js';
import type {
  ComposerInputParams,
  ComposerInputTrailingParams,
  LeadingComposerParams,
  MessageComposerFactory,
} from './types.js';
import {
  AddAttachmentsButton,
  ComposerDictationButton,
} from '../ComposerButtons.js';
import { MessageComposerInputView } from '../MessageComposerInputView.js';

const Nothing = () => null;

// Defaults that name their views when they render: see DefaultAgentSessionComponentFactory.
/** The views a `MessageComposer` shows unless told otherwise. */
export const DefaultMessageComposerFactory: MessageComposerFactory =
  Object.freeze({
    LeadingComposerView: (props: LeadingComposerParams) => (
      <AddAttachmentsButton {...props} />
    ),
    ComposerInputView: (props: ComposerInputParams) => (
      <MessageComposerInputView {...props} />
    ),
    ComposerInputTrailingView: (props: ComposerInputTrailingParams) => (
      <ComposerDictationButton {...props} />
    ),
    TrailingComposerView: Nothing,
    ComposerPickerView: (props: ComposerPickerParams) => (
      <MessageComposerPickerView {...props} />
    ),
  });
