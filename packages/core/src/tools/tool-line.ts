import { type Frame } from '../socket/socket.js';
import { nested, text } from '../socket/fields.js';
import { ToolCallContext } from './context.js';
import { type ToolLine } from './types.js';
import { objectOf } from '../internal/guards.js';

/** The calls that asked to be held, waiting on the router's `tool_held` or `tool_cancel`. */
export class Holds {
  private readonly waiting = new Map<
    string,
    { answer: Promise<boolean>; settle(held: boolean): void }
  >();
  private readonly holding = new Set<string>();

  /** Sends the hold and waits for the router to say whether the call was. */
  async ask(
    id: string,
    send: () => void,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (signal?.aborted) {
      return false;
    }
    if (this.held(id)) return true;
    const pending = this.waiting.get(id);
    if (pending) return pending.answer;
    let settle!: (held: boolean) => void;
    const answer = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    this.waiting.set(id, { answer, settle });
    const aborted = () => this.answer(id, false);
    signal?.addEventListener('abort', aborted, { once: true });
    try {
      send();
      return await answer;
    } finally {
      signal?.removeEventListener('abort', aborted);
      if (this.waiting.get(id)?.answer === answer) this.answer(id, false);
    }
  }

  /** Record a hold before the next frame can cancel the call. */
  answer(id: string, held: boolean): void {
    const pending = this.waiting.get(id);
    if (!pending) return;
    this.waiting.delete(id);
    if (held) this.holding.add(id);
    pending.settle(held);
  }

  /** Whether the router keeps this call going when the caller talks over the agent. */
  held(id: string): boolean {
    return this.holding.has(id);
  }

  /** Drops what is known about a call once it has finished. */
  forget(id: string): void {
    this.holding.delete(id);
    this.answer(id, false);
  }

  /** Ends waits whose acknowledgement can no longer arrive on this connection. */
  clear(): void {
    for (const pending of this.waiting.values()) {
      pending.settle(false);
    }
    this.waiting.clear();
    this.holding.clear();
  }
}

/** A call's way back to its session, over the socket that delivered it. */
export function socketLine(
  send: (frame: Record<string, unknown>) => void,
  holds: Holds,
  holdKey?: string,
): ToolLine {
  return {
    hold: (id, signal) =>
      holds.ask(
        holdKey ?? id,
        () => send({ type: 'tool_hold', tool_call_id: id }),
        signal,
      ),
    update: (id, { title, custom }) =>
      send({
        type: 'tool_update',
        tool_call_id: id,
        ...(title ? { text: title } : {}),
        ...(custom ? { custom } : {}),
      }),
  };
}

/**
 * The call a `tool_call` frame asks for, as the function is handed it. `sessionId` stands in
 * for a frame that does not name its session, as a router's from before it said does not.
 */
export function toolCallContextOf(
  frame: Frame,
  sessionId: string,
  line: ToolLine,
  lasting: AbortSignal,
): ToolCallContext {
  const user = nested(frame, 'user');
  const conversation = nested(frame, 'conversation');
  return new ToolCallContext(
    {
      id: text(frame, 'id'),
      sessionId: text(frame, 'session_id') || sessionId,
      turnId: text(frame, 'turn_id'),
      user: {
        id: user ? text(user, 'id') : '',
        name: user ? text(user, 'name') : '',
        custom: (user && objectOf(user['custom'])) ?? {},
      },
      conversation: {
        cid: conversation ? text(conversation, 'cid') : '',
        custom: (conversation && objectOf(conversation['custom'])) ?? {},
      },
      approved: frame['approved'] === true,
    },
    line,
    lasting,
  );
}
