import type {
  VoiceCallRecord,
  VoiceCallsValue,
} from '@stream-io/stream-agents/chat';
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

/** The line of a voice call, among the messages' rows. */
export type VoiceCallRow = {
  readonly call: VoiceCallRecord;
  readonly key: string;
  readonly kind: 'voice-call';
};

export type ListRow = MessageListRow | VoiceCallRow;

export const voiceCallsOf = ({ calls }: VoiceCallsValue) => ({ calls });

const callRows = new WeakMap<VoiceCallRecord, VoiceCallRow>();

// The same row for the same call, so the list renders it once.
const rowOf = (call: VoiceCallRecord): VoiceCallRow => {
  let row = callRows.get(call);
  if (!row) {
    row = { call, key: call.id, kind: 'voice-call' };
    callRows.set(call, row);
  }
  return row;
};

/**
 * The messages' rows with each call's after the turn it was made in: before what ends the latest
 * turn while nothing was asked since. One that another call followed goes right after the last
 * message before that call. A call made after a question that doesn't show, such as one
 * on another branch, doesn't show either.
 */
export const withVoiceCalls = (
  rows: MessageListRow[],
  calls: readonly VoiceCallRecord[],
): ListRow[] => {
  if (calls.length === 0 || rows.length === 0) return rows;
  const placed: ListRow[] = [...rows];
  for (const call of calls) {
    const { after } = call;
    let index = placed.length;
    if (after) {
      const { messageId, questionId } = after;
      const question =
        questionId === undefined
          ? -1
          : placed.findIndex(
              (row) =>
                row.kind === 'entry' && row.entry.message?.id === questionId,
            );
      if (question < 0 && questionId !== undefined) continue;
      const next = placed.findIndex(
        (row, at) =>
          at > question && row.kind === 'entry' && row.entry.isFromUser,
      );
      index = next < 0 ? placed.length : next;
      const last =
        messageId === undefined
          ? -1
          : placed.findIndex(
              (row) =>
                row.kind === 'entry' && row.entry.message?.id === messageId,
            );
      if (last >= question && last >= 0) {
        index = last + 1;
        while (placed[index]?.kind === 'voice-call') index++;
      }
    }
    if (index === placed.length && placed[index - 1]?.kind === 'tail') index--;
    placed.splice(index, 0, rowOf(call));
  }
  return placed;
};

export const keyOf = (row: ListRow) => row.key;

// A row reused for another takes one of its kind, which renders the same views, and the list
// estimates a row it hasn't measured from the others of its kind. A person's message with photos
// or files is a kind of its own, several times taller than one with only text. A row never
// changes kind, which would remount it: a reply gains steps and UI as it is written, so replies
// are one kind.
export const typeOf = (row: ListRow) => {
  if (row.kind !== 'entry') return row.kind;
  const { entry } = row;
  if (!entry.isFromUser) return 'assistant';
  const hasAttachments =
    entry.sentAttachments.length > 0 ||
    !!entry.pending?.attachments.length ||
    !!entry.message?.attachments.length;
  return hasAttachments ? 'user-attachments' : 'user';
};
