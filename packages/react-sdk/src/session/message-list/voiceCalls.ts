import type {
  VoiceCallRecord,
  VoiceCallsValue,
} from '@stream-io/stream-agents/chat';
import type { MessageListTurnRows } from '@stream-io/stream-agents/react';

export const voiceCallsOf = ({ calls }: VoiceCallsValue) => ({ calls });

/** A call's line in a turn: under the row at `afterRow`. */
export type TurnVoiceCall = {
  readonly call: VoiceCallRecord;
  readonly afterRow: number;
};

export type PlacedVoiceCalls = {
  /** Those made before anything was said, above the first turn. */
  readonly leading: readonly VoiceCallRecord[];
  /** The others, by the id of the turn they show in. */
  readonly byTurn: ReadonlyMap<string, readonly TurnVoiceCall[]>;
};

/**
 * Where each call's line goes: at the end of the turn it was made in, which is the latest one while
 * nothing was asked since. One that another call followed goes right after the last message before
 * that call. A call made after a question that doesn't show, such as one on another branch, doesn't
 * show either.
 */
export const voiceCallsByTurn = (
  turns: readonly MessageListTurnRows[],
  calls: readonly VoiceCallRecord[],
): PlacedVoiceCalls => {
  const leading: VoiceCallRecord[] = [];
  const byTurn = new Map<string, TurnVoiceCall[]>();
  const place = (call: VoiceCallRecord, at: number, row?: number) => {
    const turn = turns[at];
    if (!turn) {
      return;
    }
    const lines = byTurn.get(turn.id) ?? [];
    lines.push({ call, afterRow: row ?? turn.rows.length - 1 });
    byTurn.set(turn.id, lines);
  };
  const find = (id: string | undefined) => {
    if (id !== undefined) {
      for (const [at, { rows }] of turns.entries()) {
        const row = rows.findIndex(({ entry }) => entry.message?.id === id);
        if (row >= 0) {
          return { at, row };
        }
      }
    }
    return undefined;
  };
  for (const call of calls) {
    const { after } = call;
    if (!after) {
      place(call, turns.length - 1);
      continue;
    }
    const question = find(after.questionId);
    if (after.questionId !== undefined && !question) {
      continue;
    }
    const last = find(after.messageId);
    if (last && last.at >= (question?.at ?? 0)) {
      place(call, last.at, last.row);
    } else if (question) {
      place(call, question.at);
    } else if (turns[0]?.rows[0]?.entry.isFromUser) {
      leading.push(call);
    } else {
      place(call, 0);
    }
  }
  return { byTurn, leading };
};
