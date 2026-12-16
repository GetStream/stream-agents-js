import type {
  AIMessage,
  MessageAttachment,
  MessagePart,
  UIPart,
} from '../../agent-session-state.js';
import { isToolCallFinished } from '../internal/status.js';

/** The person's question on its way, shown until the conversation has its copy. */
export type AIPendingMessage = {
  /** The id its row shows under: a new one for each question, which the state shows under one id. */
  readonly id: string;
  readonly text: string;
  readonly attachments: readonly MessageAttachment[];
  /** The question as the state shows it, `isPending`. */
  readonly message: AIMessage;
};

/** A row of the list: a message, or the person's question on its way. */
export type MessageListEntry = {
  /** The message's id, or, for the copy of a question that was on its way, that question's. */
  readonly id: string;
  readonly isFromUser: boolean;
  /** Whether it is a reply that ends the conversation. */
  isLatestReply: boolean;
  /** The message, or undefined for a question on its way. */
  readonly message: AIMessage | undefined;
  /** The question on its way, until its copy arrives. */
  readonly pending: AIPendingMessage | undefined;
  /** What the person sent with a question on its way, which its copy shows rather than load it again. */
  readonly sentAttachments: readonly MessageAttachment[];
};

/** The person's question and the replies to it. */
export type MessageListTurn = {
  readonly entries: MessageListEntry[];
  readonly id: string;
};

/** Whether a reply's generated UI shows, such as `AIUIHost.canShow`. */
export type CanShowUI = (part: UIPart) => boolean;

export const showsNoUI: CanShowUI = () => false;

/** The UI the agent wrote for a reply, if any. */
export const uiPartOf = (message: AIMessage): UIPart | undefined => {
  for (const part of message.parts) {
    if (part.type === 'ui') {
      return part;
    }
  }
  return undefined;
};

// A reply the agent has started but that has nothing to show yet: no text, steps or attachments,
// and no UI that `canShowUI` says shows.
export const showsNothing = (message: AIMessage, canShowUI: CanShowUI) =>
  message.role !== 'user' &&
  message.text === '' &&
  !message.attachments.length &&
  message.parts.every((part) =>
    part.type === 'text'
      ? part.text === ''
      : part.type === 'ui'
        ? !canShowUI(part)
        : false,
  );

/**
 * Whether a finished reply has other versions to switch to. One with nothing in it, as a version
 * the agent couldn't write, still shows, for its switcher: the only way back to the others.
 */
export const hasOtherReplyVersions = (message: AIMessage) =>
  message.role !== 'user' &&
  !message.isGenerating &&
  message.branch?.of === 'reply' &&
  message.branch.count > 1;

// Whether a step is over: a round of reasoning that stopped streaming, or a call that finished.
// Text, UI and the pages it cites are the answer, not steps.
const isStepOver = (part: MessagePart) =>
  part.type === 'reasoning'
    ? !part.isStreaming
    : part.type === 'tool'
      ? isToolCallFinished(part.call)
      : true;

const isStep = (part: MessagePart) =>
  part.type === 'reasoning' || part.type === 'tool' || part.type === 'other';

/**
 * Whether the reply is being written, took steps that are all over, and shows no UI: once its
 * answer stops growing, the agent is thinking again, between its steps. An agent's backend can
 * write a round of reasoning as a step only once it is done, so nothing would show meanwhile. A
 * step still going, such as a call waiting for the person, shows itself instead.
 */
export const hasFinishedSteps = (
  message: AIMessage | undefined,
  canShowUI: CanShowUI = showsNoUI,
): message is AIMessage =>
  !!message &&
  message.role !== 'user' &&
  message.isGenerating &&
  message.parts.some(isStep) &&
  message.parts.every(isStepOver) &&
  !message.parts.some((part) => part.type === 'ui' && canShowUI(part));

/**
 * Groups the rows into turns, each starting with one of the person's messages. A row that started
 * a turn, kept in `starts`, keeps starting one: a reply that opened the first page loaded stays the
 * start of its turn when older messages load above it, so the turn keeps its key.
 */
export const turnsOf = (
  entries: readonly MessageListEntry[],
  starts = new Set<string>(),
): MessageListTurn[] =>
  entries.reduce<MessageListTurn[]>((turns, entry) => {
    const last = turns[turns.length - 1];
    if (!last || entry.isFromUser || starts.has(entry.id)) {
      starts.add(entry.id);
      turns.push({ entries: [entry], id: entry.id });
    } else {
      last.entries.push(entry);
    }
    return turns;
  }, []);
