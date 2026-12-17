import { millisecondsOf } from '../../internal/time.js';
import type { ChatChannelState, ChatEvent, ChatMessage } from './types.js';

/** `state` with `event` taken in: the same object when it changed nothing. */
export function taken(
  state: ChatChannelState,
  event: ChatEvent,
): ChatChannelState {
  if (!state.initialized) {
    return state;
  }
  const withMessages = (messages: readonly ChatMessage[]) =>
    messages === state.messages ? state : { ...state, messages };
  const message = event.message;
  switch (event.type) {
    case 'message.new':
    case 'message.updated':
    case 'message.undeleted':
      return message && isMessage(message) && shownInChannel(message)
        ? withMessages(
            placed(
              state.messages,
              message,
              event.type === 'message.new' ||
                // A restored message that is no longer held comes back if it falls among them.
                (event.type === 'message.undeleted' &&
                  fallsWithin(state, message)),
            ),
          )
        : state;
    case 'message.deleted':
      if (!message || !isMessage(message)) {
        return state;
      }
      return withMessages(
        event['hard_delete'] === true
          ? state.messages.some(({ id }) => id === message.id)
            ? state.messages.filter(({ id }) => id !== message.id)
            : state.messages
          : placed(state.messages, message, false),
      );
    case 'user.messages.deleted':
      return withMessages(
        withoutUserMessages(
          state.messages,
          event['user'],
          event['hard_delete'] === true,
          event['created_at'],
        ),
      );
    case 'channel.truncated': {
      // Only what was written before its cutoff goes, or everything when it has none.
      const cutoff = millisecondsOf(
        (event['channel'] as { truncated_at?: unknown } | undefined)
          ?.truncated_at,
      );
      const kept = Number.isFinite(cutoff)
        ? state.messages.filter(
            (held) => !(millisecondsOf(held['created_at']) < cutoff),
          )
        : [];
      return {
        ...state,
        // The system message that says so.
        messages:
          message && isMessage(message) && shownInChannel(message)
            ? placed(kept, message, true)
            : kept,
        hasOlder:
          kept.length === state.messages.length ? state.hasOlder : false,
      };
    }
    default:
      return state;
  }
}

/** Whether `message` falls among the messages `state` holds: after the oldest, or all are held. */
function fallsWithin(state: ChatChannelState, message: ChatMessage): boolean {
  const oldest = state.messages[0];
  return (
    !state.hasOlder ||
    (oldest !== undefined &&
      millisecondsOf(message['created_at']) >=
        millisecondsOf(oldest['created_at']))
  );
}

/**
 * `messages` with `message` in place of the one of its id, or, when `add` is set and none is held,
 * where its `created_at` puts it.
 */
function placed(
  messages: readonly ChatMessage[],
  message: ChatMessage,
  add: boolean,
): readonly ChatMessage[] {
  const index = messages.findIndex(({ id }) => id === message.id);
  if (index >= 0) {
    const next = [...messages];
    next[index] = message;
    return next;
  }
  if (!add) {
    return messages;
  }
  const at = millisecondsOf(message['created_at']);
  let insertAt = messages.length;
  while (
    insertAt > 0 &&
    millisecondsOf(messages[insertAt - 1]?.['created_at']) > at
  ) {
    insertAt -= 1;
  }
  return [...messages.slice(0, insertAt), message, ...messages.slice(insertAt)];
}

/**
 * `messages` without those `user` wrote: gone when `hard`, else shown as deleted at `deletedAt`,
 * as are the quotes of them.
 */
function withoutUserMessages(
  messages: readonly ChatMessage[],
  user: unknown,
  hard: boolean,
  deletedAt: unknown,
): readonly ChatMessage[] {
  const userId = (user as { id?: unknown } | undefined)?.id;
  if (typeof userId !== 'string') {
    return messages;
  }
  const theirs = (message: unknown) =>
    (message as { user?: { id?: unknown } } | undefined)?.user?.id === userId;
  const deleted = (message: ChatMessage): ChatMessage =>
    message['type'] === 'deleted'
      ? message
      : {
          ...message,
          attachments: [],
          type: 'deleted',
          deleted_at: deletedAt ?? new Date().toISOString(),
        };
  let changed = false;
  const next: ChatMessage[] = [];
  for (const message of messages) {
    if (theirs(message)) {
      changed = true;
      if (!hard) {
        next.push(deleted(message));
      }
      continue;
    }
    const quoted = message['quoted_message'];
    if (isMessage(quoted) && theirs(quoted)) {
      changed = true;
      next.push({ ...message, quoted_message: deleted(quoted) });
      continue;
    }
    next.push(message);
  }
  return changed ? next : messages;
}

export function sorted(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .map((message, index) => ({
      message,
      index,
      at: millisecondsOf(message['created_at']),
    }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map(({ message }) => message);
}

/** Whether a message is the channel's own rather than only a thread's. */
export function shownInChannel(message: ChatMessage): boolean {
  return !message['parent_id'] || message['show_in_channel'] === true;
}

export function isMessage(value: unknown): value is ChatMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string'
  );
}
