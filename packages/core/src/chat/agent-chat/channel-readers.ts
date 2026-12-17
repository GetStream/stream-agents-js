import type { Channel as StreamChatChannel } from 'stream-chat';
import type { Channel as StreamChat9Channel } from 'stream-chat-v9';
import { onPruned } from '../branches/rewinds.js';
import { ChatChannel } from '../connection/channel.js';
import type { AgentChatMessage } from './types.js';

// Reading a channel, on this package's own chat client or stream-chat 9 or 10.

interface ReaderEvents {
  /** The channel's messages, oldest first, each time they change. */
  messages(
    messages: readonly AgentChatMessage[],
    hasOlderMessages: boolean,
  ): void;
  /** A live update of a message, which may carry more of a reply's thinking. */
  updated(message: AgentChatMessage): void;
  /** Reading the channel again failed, outside any call that could reject with it. */
  failed(error: Error): void;
}

export interface ChannelReader {
  /** The built-in chat connection stopped retrying and was evicted. */
  readonly refused?: boolean;
  start(): Promise<void>;
  loadOlder(loaded: readonly AgentChatMessage[]): Promise<void>;
  /** Reads the latest page again, into `messages`. */
  readLatest(): Promise<void>;
  stop(): void;
}

/** What this module reads of a stream-chat 10 channel. */
type ChannelV10 = Pick<
  StreamChatChannel,
  'messagePaginator' | 'on' | 'activate' | 'watch' | 'reload'
>;

/** What this module reads of a stream-chat 9 channel. */
type ChannelV9 = Pick<
  StreamChat9Channel,
  'state' | 'on' | 'query' | 'watch' | 'getClient'
>;

export function readerFor(
  channel: unknown,
  pageSize: number,
  events: ReaderEvents,
): ChannelReader {
  if (channel instanceof ChatChannel) {
    return readerOwn(channel, pageSize, events);
  }
  if (typeof channel !== 'object' || channel === null) {
    throw new TypeError(
      'Expected a channel of session.chat() or of a stream-chat 9 or 10 client',
    );
  }
  if ('messagePaginator' in channel) {
    return readerV10(channel as ChannelV10, pageSize, events);
  }
  if (isChannelV9(channel)) {
    return readerV9(channel, pageSize, events);
  }
  throw new TypeError(
    'Expected a channel of session.chat() or of a stream-chat 9 or 10 client',
  );
}

/** A stream-chat 9 channel, by the parts readerV9 reads. */
function isChannelV9(channel: object): channel is ChannelV9 {
  const candidate = channel as Partial<Record<keyof ChannelV9, unknown>>;
  const state = candidate.state as { messages?: unknown } | undefined;
  return (
    Array.isArray(state?.messages) &&
    typeof candidate.on === 'function' &&
    typeof candidate.watch === 'function' &&
    typeof candidate.query === 'function' &&
    typeof candidate.getClient === 'function'
  );
}

/** stream-chat 10: the messages are the channel's paginator's, which keeps them current. */
function readerV10(
  channel: ChannelV10,
  pageSize: number,
  events: ReaderEvents,
): ChannelReader {
  const stops: (() => void)[] = [];
  return {
    async start() {
      const paginator = channel.messagePaginator;
      paginator.pageSize = pageSize;
      stops.push(
        paginator.state.subscribeWithSelector(
          ({ items, hasMoreTail }) => ({ items, hasMoreTail }),
          ({ items, hasMoreTail }) =>
            events.messages([...(items ?? [])], hasMoreTail),
        ),
      );
      // Every update rather than the list kept for us: each live update carries its own window of
      // a reply's thinking, and the list folds them into one.
      const updates = channel.on('message.updated', (event) => {
        if (event.message) {
          events.updated(event.message);
        }
      });
      stops.push(() => updates.unsubscribe());
      // On screen, so it is loaded again after a reconnect: a channel that is only watched is not.
      stops.push(channel.activate());
      await channel.watch({ messages: { limit: pageSize } });
    },
    async loadOlder() {
      const paginator = channel.messagePaginator;
      if (!paginator.hasMoreTail) {
        return;
      }
      await paginator.toTail();
      if (paginator.lastQueryError) {
        throw paginator.lastQueryError;
      }
    },
    async readLatest() {
      // 10's query places no messages; reload pages them in again.
      await channel.reload();
    },
    stop() {
      for (const stop of stops.splice(0)) {
        stop();
      }
    },
  };
}

/** stream-chat 9: the messages are `channel.state.messages`, read again on each change. */
function readerV9(
  channel: ChannelV9,
  pageSize: number,
  events: ReaderEvents,
): ChannelReader {
  const stops: (() => void)[] = [];
  let hasOlderMessages = false;
  // Once an older page came back short, a later read of the latest page doesn't bring it back.
  let reachedStart = false;
  let stopped = false;
  const publish = () =>
    events.messages(
      [...channel.state.messages] as AgentChatMessage[],
      hasOlderMessages,
    );
  const watchLatest = async () => {
    const watched = await channel.watch({ messages: { limit: pageSize } });
    if (stopped) {
      return;
    }
    hasOlderMessages =
      !reachedStart && (watched.messages?.length ?? 0) >= pageSize;
    publish();
  };
  return {
    async start() {
      const subscription = channel.on((event) => {
        // Chat's rewind events are newer than stream-chat 9's list of event types.
        const type: string = event.type;
        if (type === 'message.updated' && event.message) {
          events.updated(event.message as AgentChatMessage);
        }
        // A rewind is pruned from the state before the channel's listeners run (see followRewinds).
        if (
          type === 'message.new' ||
          type === 'message.updated' ||
          type === 'message.deleted' ||
          type === 'channel.truncated' ||
          type === 'channel.rewound' ||
          type === 'notification.channel_rewound'
        ) {
          publish();
        }
      });
      stops.push(() => subscription.unsubscribe());
      // Dropped by a rewind of this device's, which the channel says nothing of.
      stops.push(onPruned(channel, publish));
      const reconnected = channel
        .getClient()
        .on('connection.changed', (event) => {
          if (event.online) {
            watchLatest().catch((error: unknown) => {
              if (!stopped) {
                events.failed(
                  error instanceof Error ? error : new Error(String(error)),
                );
              }
            });
          }
        });
      stops.push(() => reconnected.unsubscribe());
      // A channel this client read before shows what it had at once, while the latest page loads.
      if (channel.state.messages.length > 0) {
        publish();
      }
      await watchLatest();
    },
    async loadOlder(loaded) {
      const oldest = loaded[0]?.id;
      if (!oldest) {
        return;
      }
      const page = await channel.query({
        messages: { id_lt: oldest, limit: pageSize },
      });
      if (stopped) {
        return;
      }
      hasOlderMessages = page.messages.length >= pageSize;
      reachedStart = !hasOlderMessages;
      publish();
    },
    readLatest: watchLatest,
    stop() {
      stopped = true;
      for (const stop of stops.splice(0)) {
        stop();
      }
    },
  };
}

/** This package's own channel: the messages are its `state`, which the socket keeps current. */
function readerOwn(
  channel: ChatChannel,
  pageSize: number,
  events: ReaderEvents,
): ChannelReader {
  const stops: (() => void)[] = [];
  let refused = false;
  return {
    get refused() {
      return refused;
    },
    async start() {
      stops.push(
        channel.onRefused((error) => {
          refused = true;
          events.failed(error);
        }),
      );
      stops.push(
        channel.state.subscribeWithSelector(
          ({ messages, hasOlder, initialized }) => ({
            messages,
            hasOlder,
            initialized,
          }),
          ({ messages, hasOlder, initialized }) => {
            // A channel this client read before shows what it had at once, while the latest page loads.
            if (initialized) {
              events.messages([...messages] as AgentChatMessage[], hasOlder);
            }
          },
        ),
      );
      // Every update rather than the list kept for us: each live update carries its own window of
      // a reply's thinking, and the list folds them into one.
      const updates = channel.on('message.updated', (event) => {
        if (event.message) {
          events.updated(event.message as AgentChatMessage);
        }
      });
      stops.push(() => updates.unsubscribe());
      // On screen, so it is read again after a reconnect.
      stops.push(channel.activate((error) => events.failed(error)));
      await channel.watch(pageSize);
    },
    async loadOlder() {
      if (channel.state.getLatestValue().hasOlder) {
        await channel.loadOlder(pageSize);
      }
    },
    async readLatest() {
      await channel.watch(pageSize);
    },
    stop() {
      for (const stop of stops.splice(0)) {
        stop();
      }
    },
  };
}
