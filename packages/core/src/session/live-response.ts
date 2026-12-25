import { EventsOverrunError, RouterError } from '../errors/index.js';
import type { Items } from './responses/items.js';
import type { SessionEvent } from './types.js';
import { isConsentRefusal } from './consent.js';
import { nested, text } from '../socket/fields.js';

/** The answer across all steps of one question, including any work after tool calls. */
export interface FinalResponse {
  readonly text: string;
  readonly reasoning: string;
  readonly blocked: boolean;
  readonly interrupted: boolean;
  /**
   * Why the model stopped before it finished the reply, such as `max_output_tokens`,
   * `content_filter` or `schema_failed`: the last reason given, when more than one step of the
   * reply was cut off. Absent when every step is whole.
   */
  readonly incompleteReason?: string;
  readonly items: Items;
}

/** Abandon this read without interrupting the agent or other readers. */
export interface WaitOptions {
  readonly signal?: AbortSignal | undefined;
}

/** Starts before the POST, since a reply can reach the socket before its handle arrives. */
export class LiveResponse {
  readonly requestId: string;
  private readonly limit: number;
  private unsubscribe: (() => void) | undefined;
  private readonly buffer: SessionEvent[] = [];
  private count = 0;
  private readonly waiting = new Set<() => void>();
  private readonly steps: string[] = [];
  private partial = '';
  private reasoning = '';
  private incompleteReason: string | undefined;
  private result: Omit<FinalResponse, 'items'> | RouterError | undefined;

  constructor(requestId: string, limit: number, unsubscribe: () => void) {
    this.requestId = requestId;
    this.limit = limit;
    this.unsubscribe = unsubscribe;
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  push(event: SessionEvent): void {
    // A confirmation the router refused is of a sign-in, not of this reply.
    if (this.result || isConsentRefusal(event.frame)) return;
    const command = nested(event.frame, 'command');
    const requestId = text(
      command ?? nested(event.frame, 'message') ?? event.frame,
      'request_id',
    );
    if (requestId && requestId !== this.requestId) return;
    if (event.kind === 'error') {
      this.result = new RouterError(
        0,
        'session events',
        event.error || 'the router reported an error',
        {
          code: text(event.frame, 'code') || undefined,
          type: text(event.frame, 'error_type') || undefined,
          docUrl: text(event.frame, 'doc_url') || undefined,
        },
      );
      this.detach();
      this.wake();
      return;
    }
    this.buffer[this.count++ % this.limit] = event;
    switch (event.kind) {
      case 'command_stopped':
        if (
          command &&
          ['cancelled', 'interrupted'].includes(text(command, 'state'))
        ) {
          this.finish(false, true);
          return;
        }
        break;
      case 'response_delta':
        if (event.frame['replace'] === true) this.partial = '';
        this.partial += event.text;
        break;
      case 'reasoning_delta':
        this.reasoning += event.text;
        break;
      case 'responded':
        this.completeStep(event.text || this.partial);
        this.incompleteReason = event.incompleteReason ?? this.incompleteReason;
        if (!event.pendingWork || event.interrupted) {
          this.finish(false, event.interrupted);
          return;
        }
        break;
      case 'blocked':
      case 'interrupted':
        this.finish(event.kind === 'blocked', event.kind === 'interrupted');
        return;
    }
    this.wake();
  }

  finish(blocked: boolean, interrupted: boolean): void {
    this.completeStep(this.partial);
    this.result = {
      text: this.steps.join('\n'),
      reasoning: this.reasoning,
      blocked,
      interrupted,
      ...(this.incompleteReason
        ? { incompleteReason: this.incompleteReason }
        : {}),
    };
    this.detach();
    this.wake();
  }

  async wait(signal?: AbortSignal): Promise<Omit<FinalResponse, 'items'>> {
    while (!this.result) await this.changed(signal);
    if (this.result instanceof RouterError) throw this.result;
    return this.result;
  }

  async *events(signal?: AbortSignal): AsyncGenerator<SessionEvent> {
    let cursor = 0;
    while (true) {
      signal?.throwIfAborted();
      if (this.count - cursor > this.limit) {
        throw new EventsOverrunError(this.limit);
      }
      if (cursor < this.count) {
        yield this.buffer[cursor++ % this.limit]!;
      } else if (this.result instanceof RouterError) {
        throw this.result;
      } else if (this.result) {
        return;
      } else {
        await this.changed(signal);
      }
    }
  }

  private completeStep(value: string): void {
    if (value) this.steps.push(value);
    this.partial = '';
  }

  private changed(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
      const wake = () => {
        signal?.removeEventListener('abort', abort);
        resolve();
      };
      const abort = () => {
        this.waiting.delete(wake);
        reject(signal?.reason);
      };
      this.waiting.add(wake);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }

  private wake(): void {
    for (const wake of this.waiting) wake();
    this.waiting.clear();
  }
}
