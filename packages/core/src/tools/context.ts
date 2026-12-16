import { CallNotHeldError } from '../errors/index.js';
import { anySignal } from '../internal/abort.js';
import type {
  ToolCallFields,
  ToolCallUpdate,
  ToolConversation,
  ToolLine,
  ToolUser,
} from './types.js';

/**
 * The call a function is running for.
 *
 * Built without a line, as in a unit test of the function, its methods do nothing.
 */
export class ToolCallContext implements ToolCallFields {
  readonly id: string;
  readonly sessionId: string;
  readonly turnId: string;
  readonly user: ToolUser;
  readonly conversation: ToolConversation;
  readonly approved: boolean;
  /**
   * Aborts once nobody waits on the call any more: the model cancelled it (unless it was held,
   * `disallowInterruptions`), it took longer than its timeout, its session ended, or its worker
   * was stopped.
   * What it returns after that is thrown away, so pass it on to whatever the function waits
   * on, such as a `fetch`, and stop there.
   */
  readonly signal: AbortSignal;
  private readonly line: ToolLine | undefined;
  private readonly lasting: AbortSignal;

  /**
   * `lasting` is what still stops the call once it is held: its socket ending, and its
   * timeout. `signal` is what stops it otherwise, `lasting` when left out.
   */
  constructor(
    fields: Partial<ToolCallFields> = {},
    line?: ToolLine,
    lasting?: AbortSignal,
    signal?: AbortSignal,
  ) {
    this.id = fields.id ?? '';
    this.sessionId = fields.sessionId ?? '';
    this.turnId = fields.turnId ?? '';
    this.user = fields.user ?? { id: '', name: '', custom: {} };
    this.conversation = fields.conversation ?? { cid: '', custom: {} };
    this.approved = fields.approved ?? false;
    this.line = line;
    this.lasting = lasting ?? new AbortController().signal;
    this.signal = signal ?? this.lasting;
  }

  /**
   * Keeps the call going from now on when the caller talks over the agent, which is what a
   * write that must not be left halfway wants: from then on only the call's timeout and its
   * socket ending stop it. Rejects with a `CallNotHeldError` when the call was stopped before
   * it could be held, so the write should not start.
   */
  async disallowInterruptions(): Promise<void> {
    if (!this.line || !this.id) {
      return;
    }
    const held = await this.line.hold(this.id, this.lasting);
    if (!held || this.lasting.aborted) {
      throw new CallNotHeldError(this.id);
    }
  }

  /**
   * Tells the people in the conversation how the call is going. A string is a new title, such
   * as "Comparing 40 flights"; an object can also carry `custom` data for their app to show.
   */
  update(update: string | ToolCallUpdate): void {
    if (this.line && this.id) {
      this.line.update(
        this.id,
        typeof update === 'string' ? { title: update } : update,
      );
    }
  }

  /** The same call, which also stops when `signal` aborts once it is held. */
  lastingUntil(signal: AbortSignal): ToolCallContext {
    return new ToolCallContext(
      this,
      this.line,
      anySignal([this.lasting, signal]),
      anySignal([this.signal, signal]),
    );
  }

  /**
   * The same call, whose `signal` also aborts when `signal` does.
   *
   * @internal
   */
  stoppedBy(signal: AbortSignal): ToolCallContext {
    return new ToolCallContext(
      this,
      this.line,
      this.lasting,
      anySignal([this.signal, signal]),
    );
  }
}
