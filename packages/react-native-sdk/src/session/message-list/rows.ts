import type {
  MessageListRow,
  RowPosition,
} from '@stream-io/stream-agents/react';
import { Easing, FadeIn } from 'react-native-reanimated';
import { primitives } from '../../internal/tokens';

// From the design tokens: messages 16 apart, a reply with 8 of its own around it.
const MESSAGE_GAP = primitives.spacingXs + primitives.spacingMd;

export const ROW_GAPS: Record<RowPosition, number> = {
  message: MESSAGE_GAP,
  turn: MESSAGE_GAP,
};

export const REPLY_ACTIONS_IN = FadeIn.duration(200).easing(
  Easing.out(Easing.ease),
);

export const THINKING_IN = REPLY_ACTIONS_IN;

export const THINKING_AFTER_RISE = REPLY_ACTIONS_IN.delay(250);

export const keyOf = (row: MessageListRow) => row.key;

// A row reused for another takes one of its kind, which renders the same views, and the list
// estimates a row it hasn't measured from the others of its kind. A person's message with photos
// or files is a kind of its own, several times taller than one with only text. A row never
// changes kind, which would remount it: a reply gains steps and UI as it is written, so replies
// are one kind.
export const typeOf = (row: MessageListRow) => {
  if (row.kind === 'tail') return 'tail';
  const { entry } = row;
  if (!entry.isFromUser) return 'assistant';
  const hasAttachments =
    entry.sentAttachments.length > 0 ||
    !!entry.pending?.attachments.length ||
    !!entry.message?.attachments.length;
  return hasAttachments ? 'user-attachments' : 'user';
};
