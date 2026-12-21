import type { AgentChatMessage } from '../agent-chat/types.js';
import {
  branchErrorOf,
  type SupportBranch,
  supportBranchOf,
} from '../branches/marks.js';
import type { Schemas } from '../../client/client.js';
import { AgentBranchError, RouterError } from '../../errors/index.js';
import { messageField } from '../message-field.js';

/**
 * The response an edit of the person's message goes through: the one whose reply is shown after
 * it, answering the same question. The question keeps the mark of the response that first
 * answered it, which regenerating the reply hides, and the router edits only through a response
 * on the conversation. The question's own when no reply to it is shown.
 */
export function answeringOf<M extends AgentChatMessage>(
  shown: readonly M[],
  question: M,
  place: SupportBranch,
): string {
  const asked = place.questionResponseId || place.responseId;
  const at = shown.indexOf(question);
  for (const message of at < 0 ? [] : shown.slice(at + 1)) {
    const mark = supportBranchOf(message);
    if (mark?.of === 'question') {
      break;
    }
    if (
      mark?.of === 'reply' &&
      (mark.questionResponseId || mark.responseId) === asked
    ) {
      return mark.responseId;
    }
  }
  return place.responseId;
}

/** What the conversation shows: the channel's own messages, or another version from where they part. */
export type View<M> = typeof LIVE | Overlay<M>;

/** The channel's own messages, as they are. */
export const LIVE = { kind: 'live' } as const;

/** Another version of the conversation, shown in place of the channel's from one message on. */
export interface Overlay<M> {
  readonly kind: 'overlay';
  /** The channel's message the versions part at: it and everything after are not shown. */
  readonly forkId: string;
  /** The version's messages from there, as the router copied them, made Stream messages. */
  readonly items: readonly M[];
  /** Its newest response, which bringing it back ends at. */
  readonly leafResponseId: string;
}

/**
 * The channel's message a branch read back parts from the channel at. The router's copy starts
 * where the branch leaves the conversation, which can be at a message the channel still shows,
 * such as the question of a regenerated reply, under its id or a copy's. Otherwise it parts at
 * the message switched from, or where the version shown parts, for a message of that version.
 */
export function forkOf<M extends AgentChatMessage>(
  channel: readonly M[],
  firstId: string,
  view: View<M>,
  source: M,
): string | undefined {
  const shared = channel.find(
    (message) =>
      message.id === firstId ||
      messageField(message, 'resent_from') === firstId,
  );
  if (shared) {
    return shared.id;
  }
  if (view.kind === 'overlay' && view.items.includes(source)) {
    return view.forkId;
  }
  return channel.some((message) => message.id === source.id)
    ? source.id
    : undefined;
}

/**
 * A message of a branch read back, as the channel's own messages are: the app's fields top
 * level and times as Dates in stream-chat 9; under `custom` and in nanoseconds in 10, which
 * `like`, one of the channel's messages, shows by its `created_at`.
 */
export function streamMessageOf(
  item: Schemas['BranchMessage'],
  like: object | undefined,
): AgentChatMessage & Record<string, unknown> {
  const at = Date.parse(item.created_at);
  const cid = (like as { cid?: unknown } | undefined)?.cid;
  const common = {
    id: item.id,
    text: item.text,
    type: 'regular',
    status: 'received',
    attachments: [...item.attachments],
    user: { id: item.user_id },
    ...(typeof cid === 'string' ? { cid } : {}),
  };
  if (
    typeof (like as { created_at?: unknown } | undefined)?.created_at ===
    'number'
  ) {
    return {
      ...common,
      custom: { ...item.custom },
      created_at: at * 1e6,
      updated_at: at * 1e6,
    };
  }
  return {
    ...item.custom,
    ...common,
    created_at: new Date(at),
    updated_at: new Date(at),
  };
}

/**
 * Whether the router refused a regenerate or an edit for the response it went through: no
 * longer on the conversation, or the conversation changed (409 without a branch code), or not
 * known (404).
 */
export function stale(error: unknown): boolean {
  // switch_unfinished is the router finishing an earlier switch, which a retry clears: the
  // conversation the remembered response is on did not change.
  return (
    error instanceof RouterError &&
    ((error.status === 409 &&
      branchErrorOf(error) === undefined &&
      error.code !== 'switch_unfinished') ||
      error.status === 404)
  );
}

/** A router refusal of a branch in the person's words, or the error as it was. */
export function branchError(error: unknown): unknown {
  const code = branchErrorOf(error);
  return code ? new AgentBranchError(code, error) : error;
}
