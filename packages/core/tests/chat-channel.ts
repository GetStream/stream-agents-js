import { StateStore } from '@stream-io/state-store';
import { ChatChannel } from '../src/chat/connection/channel.js';
import { type ChatConnection } from '../src/chat/connection/connection.js';
import {
  type ChatConnectionState,
  type ChatEvent,
} from '../src/chat/connection/types.js';

type Message = { id: string; [field: string]: unknown };

/**
 * A channel of this package's own chat client, read from pages a test sets rather than from
 * Stream Chat: `latest` is what reading the latest page brings, and `older` what the page
 * before the oldest message brings, or the error it fails with.
 */
export class TestChannel extends ChatChannel {
  /** What the next read of the latest page brings. */
  latest: Message[] = [];
  /** What the next read of an older page brings, or the error it fails with. */
  older: Message[] | Error = [];
  /** What the next read of the latest page fails with, if anything. */
  watchError: Error | undefined;
  /** The older pages asked for. */
  readonly queried: { id_lt: string; limit: number }[] = [];
  private subscribed = 0;

  constructor(cid = 'agent:kept') {
    const holder: { channel?: TestChannel } = {};
    const connection = {
      state: new StateStore<ChatConnectionState>({ kind: 'idle' }),
      post: async (_path: string, body: Record<string, unknown>) =>
        holder.channel!.answer(body),
    };
    const [type = 'agent', ...rest] = cid.split(':');
    super(connection as unknown as ChatConnection, type, rest.join(':'));
    holder.channel = this;
  }

  /** How many listeners are on the channel's events. */
  get listeners(): number {
    return this.subscribed;
  }

  override on(type: string, handler: (event: ChatEvent) => void) {
    const subscription = super.on(type, handler);
    this.subscribed += 1;
    let gone = false;
    return {
      unsubscribe: () => {
        if (!gone) {
          gone = true;
          this.subscribed -= 1;
        }
        subscription.unsubscribe();
      },
    };
  }

  /** One event of the channel, as the socket delivers it. */
  emit(event: { type: string; message?: Message; [field: string]: unknown }) {
    this.received({ cid: this.cid, ...event } as ChatEvent);
  }

  /** The socket coming back. */
  reconnect(): void {
    this.recover();
  }

  private async answer(
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const messages = body['messages'] as { limit: number; id_lt?: string };
    if (messages.id_lt !== undefined) {
      this.queried.push({ id_lt: messages.id_lt, limit: messages.limit });
      if (this.older instanceof Error) {
        throw this.older;
      }
      return { messages: this.older };
    }
    if (this.watchError) {
      throw this.watchError;
    }
    return { messages: this.latest.slice(-messages.limit) };
  }
}
