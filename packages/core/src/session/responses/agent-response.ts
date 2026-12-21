import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import type {
  FinalResponse,
  LiveResponse,
  WaitOptions,
} from '../live-response.js';
import type { SessionEvent } from '../types.js';
import { ConfigurationError } from '../../errors/index.js';
import { Items } from './items.js';

/**
 * One turn, and a way to read what it was made of.
 *
 * `create` returns as soon as the agent has started answering rather than when it has
 * finished, because a model takes seconds and a request that waited them out would time out
 * on anything worth asking. On a watched session, `text()` waits for the full answer and
 * `stream()` follows it live. Wait for one answer before asking the next on the same
 * session: not every socket event names its request. `items.unwind()` reads what has been
 * written down so far.
 *
 * A turn the router gave no id (an incognito session, a speech-to-speech session, or the
 * retry of a `requestId` it already took) has no items of its own: reading them fails with
 * `UnnamedTurnError` rather than reading every turn in the session.
 */
export class AgentResponse {
  readonly created: Schemas['AgentResponse'];
  readonly items: Items;
  private readonly live: LiveResponse | undefined;

  constructor(
    client: StreamAgents,
    created: Schemas['AgentResponse'],
    live?: LiveResponse,
  ) {
    this.created = created;
    this.items = new Items(client, created.session_id, created.id, true);
    this.live = live;
  }

  /**
   * The backend's id for this turn: empty for a session that records nothing, a
   * speech-to-speech session, and the retry of a `requestId` already taken.
   */
  get id(): string {
    return this.created.id;
  }

  get status(): Schemas['AgentResponse']['status'] {
    return this.created.status;
  }

  /**
   * Waits through tool calls. The result remains available after streaming.
   * When a reconnect cannot replay the rest of a finished answer, this resolves with
   * `interrupted: true` and the text received so far. A question the session automatically
   * asks again after a router restart is a separate turn. Follow it on the session.
   */
  async wait(options: WaitOptions = {}): Promise<FinalResponse> {
    const result = await this.watched().wait(options.signal);
    return { ...result, items: this.items };
  }

  /** The full reply, with a newline between nonempty steps. */
  async text(options: WaitOptions = {}): Promise<string> {
    return (await this.wait(options)).text;
  }

  /**
   * Follows this reply without consuming `session.events()`. Start reading promptly:
   * falling more than 256 events behind raises `EventsOverrunError`, but `wait()` still works.
   */
  async *events(options: WaitOptions = {}): AsyncGenerator<SessionEvent> {
    yield* this.watched().events(options.signal);
  }

  /** Yields text deltas, or the complete text once for a step that sent no deltas. */
  async *stream(options: WaitOptions = {}): AsyncGenerator<string> {
    let streamed = false;
    for await (const event of this.events(options)) {
      if (event.kind === 'response_delta' && event.text) {
        streamed = true;
        yield event.text;
      } else if (event.kind === 'responded') {
        if (!streamed && event.text) yield event.text;
        streamed = false;
      }
    }
  }

  private watched(): LiveResponse {
    if (!this.live) {
      throw new ConfigurationError(
        'cannot wait for or stream a response without a watched session; open or attach a live session, or read response.items instead',
      );
    }
    return this.live;
  }
}
