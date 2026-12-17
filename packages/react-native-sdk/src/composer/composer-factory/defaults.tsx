import {
  type ComposerPickerParams,
  MessageComposerPickerView,
} from '../chat-options/MessageComposerPickerView';
import type {
  ComposerInputParams,
  ComposerInputTrailingParams,
  LeadingComposerParams,
  MessageComposerFactory,
} from './types';
import {
  AddAttachmentsButton,
  ComposerDictationButton,
} from '../ComposerButtons';
import { MessageComposerInputView } from '../MessageComposerInputView';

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
