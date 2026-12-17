import { EventsOverrunError, reportListenerError } from '../errors/index.js';
import type { ScopedLogger } from '../logger.js';
import type { SessionEvent } from './types.js';

/**
 * How many events are held for one reader of `events()` that has not taken them yet, and for
 * the first reader while there is none.
 *
 * Past this a reader is ended rather than the socket stalled or a hole left in what it reads,
 * as Swift's are; while nobody reads, the oldest is dropped, since a conversation nobody is
 * watching should still be held. A tool call is answered by the session's own loop rather than
 * by whoever is iterating, so neither ever drops a turn.
 */
export const BUFFERED_EVENTS = 256;

/** One caller's `events()`: what arrived for it, and how to tell it more has. */
interface Reader {
  queue: SessionEvent[];
  wake: (() => void) | undefined;
  /** Fallen too far behind: it throws once it has read what it holds. */
  behind: boolean;
  /**
   * How many more than the bound it may hold: what a replay told it at once, given back as it
   * reads. A reader that reads along is not behind for a replay, nor for what follows it before
   * it has had the chance to read the replay.
   */
  room: number;
}

/**
 * Who a session tells each event: every loop over its `events()`, each handler `on` registered,
 * and, while nobody reads, a backlog for the first loop to start with.
 */
export class SessionEvents {
  /** What arrived while nobody was reading, for the first reader to start with. */
  private readonly backlog: SessionEvent[] = [];
  private readonly readers = new Set<Reader>();
  /** What `on` registered, by the kind of event each wants. */
  private readonly handlers = new Map<
    string,
    Set<(event: SessionEvent) => void>
  >();
  private readonly ended: () => boolean;
  private readonly log: () => ScopedLogger;

  /** `ended` says whether the conversation is over, which ends a loop that has read all it holds. */
  constructor(ended: () => boolean, log: () => ScopedLogger) {
    this.ended = ended;
    this.log = log;
  }

  /** One loop over the session's `events()`. */
  async *read(): AsyncGenerator<SessionEvent> {
    const reader: Reader = {
      queue: this.readers.size === 0 ? this.backlog.splice(0) : [],
      wake: undefined,
      behind: false,
      room: 0,
    };
    this.readers.add(reader);
    try {
      while (true) {
        const next = reader.queue.shift();
        if (next !== undefined && reader.room > 0) {
          reader.room -= 1;
        }
        if (next !== undefined) {
          yield next;
          continue;
        }
        if (reader.behind) {
          throw new EventsOverrunError(BUFFERED_EVENTS);
        }
        if (this.ended()) {
          return;
        }
        await new Promise<void>((resolve) => {
          reader.wake = resolve;
        });
        reader.wake = undefined;
      }
    } finally {
      this.readers.delete(reader);
    }
  }

  /** Calls `handler` with each event of `kind` until the returned function is called. */
  on(kind: string, handler: (event: SessionEvent) => void): () => void {
    let handlers = this.handlers.get(kind);
    if (handlers === undefined) {
      handlers = new Set();
      this.handlers.set(kind, handlers);
    }
    const added = handlers;
    const handle = (event: SessionEvent): void => handler(event);
    added.add(handle);
    return () => {
      added.delete(handle);
    };
  }

  /**
   * Gives every reader room for `count` events told at once, over the usual bound, kept until
   * it has read them; the room never passes one bound's worth.
   */
  makeRoom(count: number): void {
    for (const reader of this.readers) {
      reader.room = Math.min(reader.room + count, BUFFERED_EVENTS);
    }
  }

  /** Wakes every reader waiting for an event, to find the conversation over. */
  wake(): void {
    for (const reader of this.readers) {
      reader.wake?.();
    }
  }

  /** Tells `event` to the handlers of its kind, then to every reader, or keeps it for the first. */
  deliver(event: SessionEvent): void {
    for (const handler of [...(this.handlers.get(event.kind) ?? [])]) {
      try {
        handler(event);
      } catch (cause) {
        // A handler runs on the socket's read, which one mistake must not stop.
        reportListenerError(cause, this.log(), `${event.kind} events`);
      }
    }
    if (this.readers.size === 0) {
      this.backlog.push(event);
      if (this.backlog.length > BUFFERED_EVENTS) {
        this.backlog.shift();
      }
      return;
    }
    for (const reader of this.readers) {
      if (reader.queue.length >= BUFFERED_EVENTS + reader.room) {
        reader.behind = true;
      } else if (!reader.behind) {
        reader.queue.push(event);
      }
      reader.wake?.();
    }
  }
}
