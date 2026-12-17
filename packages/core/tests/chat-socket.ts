import type {
  WebSocketConstructor,
  WebSocketLike,
} from '../src/backend/options.js';

/** The runtime's WebSocket, kept while a `ChatSockets` stands in for it. */
const RuntimeWebSocket = globalThis.WebSocket;

/** One chat socket the SDK opened, as Stream Chat would see it. */
export interface ChatSocket {
  readonly url: string;
  /** The user the auth message named, once it was sent. */
  user?: Record<string, unknown> & { id: string };
  closed: boolean;
  /** Ends the socket as a lost network does, with no close frame. */
  drop(): void;
}

/**
 * Stream Chat's socket, faked: it accepts every auth message with `connection.ok`, and counts who
 * is connected. Every other socket, such as the router's, is a real one.
 */
export class ChatSockets {
  readonly sockets: ChatSocket[] = [];
  /** Set to have Stream Chat refuse every socket from now on, with this error. */
  refusal: { code: number; StatusCode: number; message: string } | undefined;
  /** Whether a socket opened while another user's was still connected. */
  overlapped = false;

  /** The users with a socket open now. */
  get users(): string[] {
    return this.sockets
      .filter((socket) => !socket.closed && socket.user)
      .map((socket) => socket.user!.id);
  }

  get disconnects(): number {
    return this.sockets.filter((socket) => socket.closed && socket.user).length;
  }

  /**
   * Stands in for the global WebSocket from now on, as the chat socket takes no other: call
   * `ChatSockets.restore()` after the test.
   */
  constructor() {
    globalThis.WebSocket = this.webSocket as unknown as typeof WebSocket;
  }

  /** Puts the runtime's own WebSocket back. */
  static restore(): void {
    globalThis.WebSocket = RuntimeWebSocket;
  }

  /** The class the SDK dials with: also what to pass as the client's `webSocket` option. */
  get webSocket(): WebSocketConstructor {
    const open = (url: string) => this.open(url);
    return function socket(url: string, protocols?: string | string[]) {
      if (!new URL(url).pathname.endsWith('/api/v2/connect')) {
        return protocols
          ? new RuntimeWebSocket(url, protocols)
          : new RuntimeWebSocket(url);
      }
      return open(url);
    } as unknown as WebSocketConstructor;
  }

  private open(url: string): WebSocketLike {
    const record: ChatSocket = {
      url,
      closed: false,
      drop: () => {
        if (record.closed) {
          return;
        }
        record.closed = true;
        fake.readyState = 3;
        emit('close', { code: 1006, reason: '' });
      },
    };
    this.sockets.push(record);
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const emit = (type: string, event: unknown) => {
      for (const listener of [...(listeners.get(type) ?? [])]) {
        listener(event);
      }
      // As a WebSocket does, the handler set as a property hears it too.
      (fake as unknown as Record<string, ((event: unknown) => void) | null>)[
        `on${type}`
      ]?.(event);
    };
    const fake = {
      readyState: 0,
      binaryType: 'blob',
      addEventListener(type: string, listener: (event: unknown) => void) {
        const set = listeners.get(type) ?? new Set();
        listeners.set(type, set);
        set.add(listener);
      },
      removeEventListener(type: string, listener: (event: unknown) => void) {
        listeners.get(type)?.delete(listener);
      },
      send: (data: string) => {
        const auth = JSON.parse(data) as {
          user_details?: ChatSocket['user'];
        };
        if (!auth.user_details || record.user) {
          return;
        }
        const refusal = this.refusal;
        if (refusal) {
          setTimeout(() => {
            emit('message', {
              data: JSON.stringify({
                type: 'connection.error',
                error: refusal,
              }),
            });
            record.drop();
          });
          return;
        }
        if (this.users.length > 0) {
          this.overlapped = true;
        }
        record.user = auth.user_details;
        setTimeout(() =>
          emit('message', {
            data: JSON.stringify({
              type: 'connection.ok',
              connection_id: `conn-${this.sockets.length}`,
              me: auth.user_details,
            }),
          }),
        );
      },
      close: () => {
        if (record.closed) {
          return;
        }
        record.closed = true;
        fake.readyState = 3;
        setTimeout(() => emit('close', { code: 1000, reason: '' }));
      },
    };
    setTimeout(() => {
      fake.readyState = 1;
      emit('open', {});
    });
    return fake as unknown as WebSocketLike;
  }
}
