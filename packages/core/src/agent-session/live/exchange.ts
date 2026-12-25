import type { AIMessage, MessageAttachment } from '../types.js';
import { randomUUID } from '../../internal/ids.js';
import { attachmentsOf, isRewritten } from './helpers.js';
import type { Request } from './types.js';

/**
 * One question to the agent and its answer, as the kit's `AIConversationExchange` keeps it: the
 * messages it replaces while it is answered again, the question shown until the conversation
 * shows it, and how asking again goes after it failed.
 */
export class Exchange {
  state: 'waiting' | 'stopped' | 'failed' | 'unanswered' = 'waiting';
  /** The messages there were when it was asked: a newer one is its question, or its reply. */
  readonly known: Set<string>;
  /** When it was asked, on this device's clock. */
  readonly at = Date.now();
  /** Whether it is on its way to the router, or went: a reply can only follow that. */
  isOut = false;
  /** Whether it failed for want of the network, so it is sent again once that is back. */
  isOffline = false;
  readonly pending:
    | {
        readonly text: string;
        readonly attachments: readonly MessageAttachment[];
      }
    | undefined;
  /** The messages a regenerate or an edit answers again, from its message to the end, as they were. */
  private readonly replaced: Map<string, AIMessage>;
  /** Of those, the ones up to the next question, which its new reply can be written over. */
  private readonly rewritable: Set<string> | undefined;
  /** Where its message stood, by the one before it, so its replies are known by where they show. */
  private readonly target:
    { readonly before: string | undefined; readonly index: number } | undefined;

  constructor(
    readonly id: number,
    readonly request: Request,
    conversation: readonly AIMessage[],
  ) {
    this.known = new Set(conversation.map((message) => message.id));
    const target = request.message
      ? conversation.findIndex((message) => message.id === request.message?.id)
      : -1;
    this.replaced = new Map(
      target >= 0 && (request.kind === 'regenerate' || request.kind === 'edit')
        ? conversation.slice(target).map((message) => [message.id, message])
        : [],
    );
    const nextQuestion = conversation.findIndex(
      (message, index) =>
        target >= 0 && index > target && message.role === 'user',
    );
    this.target =
      this.replaced.size > 0
        ? { before: conversation[target - 1]?.id, index: target }
        : undefined;
    this.rewritable = new Set(
      [...this.replaced.keys()].slice(
        0,
        nextQuestion >= 0 ? nextQuestion - target : undefined,
      ),
    );
    if (request.kind === 'regenerate') {
      this.pending = undefined;
    } else {
      const edited =
        request.kind === 'edit' ? (request.message?.attachments ?? []) : [];
      this.pending = Object.freeze({
        text: request.text,
        attachments: Object.freeze([...edited, ...attachmentsOf(request)]),
      });
    }
  }

  get hasFailed(): boolean {
    return this.state === 'failed' || this.state === 'unanswered';
  }

  /** The question to show while it is on its way, or kept when it could not be sent. */
  get shownPending(): Exchange['pending'] {
    return this.state === 'waiting' || this.request.kind === 'message'
      ? this.pending
      : undefined;
  }

  /** The messages hidden while it is answered: what it replaces, and anything shown after where its message was. */
  hiddenIn(conversation: readonly AIMessage[]): ReadonlySet<string> {
    if (!this.target) {
      return new Set(this.replaced.keys());
    }
    const from = this.targetIndexIn(conversation);
    return new Set([
      ...this.replaced.keys(),
      ...conversation.slice(from).map(({ id }) => id),
    ]);
  }

  /** Its reply, once the conversation shows it: a new message of the agent's, or one it replaces written anew. */
  reply(conversation: readonly AIMessage[]): AIMessage | undefined {
    const index = conversation.length - 1;
    const last = conversation[index];
    if (!last || last.role === 'user' || last.resentFrom !== undefined) {
      return undefined;
    }
    const original =
      (this.rewritable?.has(last.id) ?? true)
        ? this.replaced.get(last.id)
        : undefined;
    if (original) {
      return isRewritten(last, original) ? last : undefined;
    }
    if (this.known.has(last.id)) {
      return undefined;
    }
    if (!this.target) {
      return last;
    }
    const target = this.targetIndexIn(conversation);
    return (this.request.kind === 'edit' ? index > target : index >= target)
      ? last
      : undefined;
  }

  /**
   * Whether the conversation shows its question: under its request id, which the router stores
   * the person's message under, or as a new message of the person's after the known ones.
   */
  hasMessageArrived(conversation: readonly AIMessage[]): boolean {
    if (conversation.some((message) => message.id === this.request.messageId)) {
      return true;
    }
    let lastKnown = -1;
    conversation.forEach((message, index) => {
      if (this.known.has(message.id)) {
        lastKnown = index;
      }
    });
    return conversation
      .slice(lastKnown + 1)
      .some(
        (message) =>
          message.role === 'user' && message.resentFrom === undefined,
      );
  }

  /**
   * What asking again sends: the same request, under the same id, after it could not be sent;
   * once the agent had it and could not answer, a new question under a new id, or, once its
   * question shows, a regenerate without a message, which the transport asks as a new question.
   */
  retryRequest(conversation: readonly AIMessage[]): Request {
    if (this.state !== 'unanswered') {
      return this.request;
    }
    if (
      this.request.kind === 'message' &&
      this.hasMessageArrived(conversation)
    ) {
      // The transport asks it with what the question went out with: its photos, its voice note,
      // what the person did in a reply's UI and the effort.
      return {
        kind: 'regenerate',
        messageId: randomUUID(),
        text: this.request.text,
        attachments: [],
      };
    }
    return { ...this.request, messageId: randomUUID() };
  }

  private targetIndexIn(conversation: readonly AIMessage[]): number {
    if (!this.target) {
      return -1;
    }
    const { before, index } = this.target;
    if (before === undefined) {
      return 0;
    }
    const at = conversation.findIndex((message) => message.id === before);
    return at >= 0 ? at + 1 : index;
  }
}
