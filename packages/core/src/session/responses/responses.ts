import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';
import { randomUUID } from '../../internal/ids.js';
import type { AgentResponse } from './agent-response.js';
import { createResponse } from './create.js';
import { Items } from './items.js';
import type {
  Branching,
  BranchResponseOptions,
  CreateResponseOptions,
  ResponseRef,
  WatchResponse,
} from './types.js';

/**
 * A session's turns.
 *
 * `items` here is the whole conversation flattened, which is how a conversation reads and
 * how it gets rendered: the question, what the agent did about it, what it said, then the
 * next question. A single turn's items come off the handle `create` returns.
 */
export class Responses {
  readonly items: Items;

  private readonly client: StreamAgents;
  private readonly sessionId: string;
  private readonly asked:
    | ((
        text: string,
        options: CreateResponseOptions & { requestId: string },
      ) => () => void)
    | undefined;
  private readonly branching: Branching | undefined;
  private readonly watch: WatchResponse | undefined;

  /**
   * An app reads a session's turns from `session.responses` rather than making one.
   *
   * `asked` hears each question as it goes, with what it goes with and the request id it goes
   * under, for a transcript that shows it before the router does and a socket that asks after it,
   * or asks it again, when it comes back. It
   * returns what takes the question back when it could not be asked. `branching`
   * hears a regenerate, an edit or an activation, and where it rewound the channel to.
   */
  constructor(
    client: StreamAgents,
    sessionId: string,
    asked?: (
      text: string,
      options: CreateResponseOptions & { requestId: string },
    ) => () => void,
    branching?: Branching,
    watch?: WatchResponse,
  ) {
    this.client = client.forSession();
    this.sessionId = sessionId;
    this.asked = asked;
    this.branching = branching;
    this.watch = watch;
    this.items = new Items(this.client, sessionId);
  }

  /**
   * Asks the agent something and names the turn it answers as.
   *
   * Every question goes with a request id, a fresh one unless `requestId` names it, so a retry
   * of it is answered once; a failure that may not have reached the router is retried with the
   * same one. A personal conversation kept in Stream Chat needs one, and with it the images, as
   * data URIs, are uploaded to the channel and shown on the person's message.
   *
   * A question the router never took is taken back out of the turns of `session.state`: one it
   * refused, or one that never left this device, as when its token could not be had or the
   * connection never opened. One that may have started a turn stays, since its reply may still
   * come: a failure of the router's own, or a connection lost before the answer. When the router
   * took the question but its answer was lost, the retry is answered with no id; the turn is then
   * looked up by what was asked, so the handle still names it.
   */
  async create(
    text: string,
    options: CreateResponseOptions = {},
  ): Promise<AgentResponse> {
    const asking = { ...options, requestId: options.requestId || randomUUID() };
    const takeBack = this.asked?.(text, asking);
    let arrived = false;
    try {
      return await createResponse(this.client, this.sessionId, text, asking, {
        watch: this.watch,
        arrived: () => {
          arrived = true;
        },
      });
    } catch (cause) {
      if (!arrived) {
        takeBack?.();
      }
      throw cause;
    }
  }

  /**
   * Goes back to a response and carries on from there, as though nothing after it was said.
   *
   * The model forgets the later turns and they drop out of `list` and `items`. An item
   * stands for the response it belongs to, so the thing a transcript renders is enough to
   * rewind to. A conversation kept in Stream Chat is rewound there too: the later turns
   * are hidden in the channel and kept as a branch that can be brought back.
   */
  async rewind(to: ResponseRef): Promise<void> {
    const responseId = responseIdOf(to);
    if (!responseId) {
      throw new ConfigurationError(
        'a response that was never recorded cannot be rewound to',
      );
    }
    await this.client.post('/v1/agents/sessions/{id}/rewind', {
      path: { id: this.sessionId },
      body: { response_id: responseId },
    });
  }

  /** The turns so far, oldest first, a page at a time. */
  list(
    options: { limit?: number; cursor?: string } = {},
  ): Promise<Schemas['AgentResponsePage']> {
    return this.client.get('/v1/agents/sessions/{id}/responses', {
      path: { id: this.sessionId },
      query: { limit: options.limit, cursor: options.cursor },
    });
  }

  /**
   * Answers the question of an earlier response again, as a new response beside it, in a
   * conversation kept in Stream Chat. The reply and everything after it are hidden in Chat and
   * kept as a branch, which `siblings` lists, `branch` reads and `activate` brings back.
   *
   * Returns as `create` does, once the agent has started answering: the answer arrives the same
   * way, in the channel and through `session.events()`. Its handle's `created.branch` says where
   * it stands among its alternatives. The session's channel, once `session.chat()` has opened it,
   * drops what was hidden as soon as this returns, from `created.rewound_to`, so the old and the
   * new answer are never shown together.
   *
   * Refused with a `RouterError` whose code is `branch_limit_reached` once the conversation has
   * used its 100 edit and regenerate points, and with a 400 for a conversation that cannot have
   * branches: shared, in a thread, answered by a dispatch worker, on a call, or a response from
   * before branches or typed during a call.
   */
  regenerate(
    response: ResponseRef,
    options: BranchResponseOptions = {},
  ): Promise<AgentResponse> {
    return this.replace(response, '', options);
  }

  /**
   * Asks `text` in place of the question of an earlier response, as a new question beside it.
   * The question, its reply and everything after them are hidden in Chat and kept as a branch.
   * Otherwise as `regenerate`.
   */
  async edit(
    response: ResponseRef,
    text: string,
    options: BranchResponseOptions = {},
  ): Promise<AgentResponse> {
    if (!text) {
      throw new ConfigurationError(
        'an edit asks text in place of the question: regenerate answers it again as it was',
      );
    }
    return this.replace(response, text, options);
  }

  /**
   * A page of the alternatives to a response, oldest first, itself among them: with `of: "reply"`
   * (the default) the answers to its question, its regenerations; with `of: "question"` the
   * questions asked in its place, its edits, each named by the first response that answered it.
   * Each has its `index`, the i of ‹ i/n ›, and whether it is `active`, on the conversation now.
   * `signal` abandons the read.
   */
  async siblings(
    response: ResponseRef,
    options: {
      of?: 'reply' | 'question';
      limit?: number;
      cursor?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<Schemas['ResponseSiblingPage']> {
    return this.client.get(
      '/v1/agents/sessions/{id}/responses/{response_id}/siblings',
      {
        path: {
          id: this.sessionId,
          response_id: recorded(response, 'listed the siblings of'),
        },
        query: { of: options.of, limit: options.limit, cursor: options.cursor },
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
  }

  /** Every alternative to a response, oldest first, fetching a page at a time. See `siblings`. */
  async *unwindSiblings(
    response: ResponseRef,
    options: {
      of?: 'reply' | 'question';
      limit?: number;
      signal?: AbortSignal;
    } = {},
  ): AsyncGenerator<Schemas['ResponseSibling']> {
    let cursor: string | undefined;
    while (true) {
      const page = await this.siblings(response, {
        ...options,
        ...(cursor ? { cursor } : {}),
      });
      yield* page.items;
      if (!page.has_more || !page.next_cursor) {
        return;
      }
      cursor = page.next_cursor;
    }
  }

  /**
   * A page of the messages a hidden branch shows, oldest first, from where it leaves the
   * conversation down to the newest response under `response`, shaped as Stream Chat messages
   * so they render in place of the channel's own. Nothing is written to Chat and the model is
   * not told: this is what a ‹ i/n › control shows. A response on the conversation answers
   * `active: true` and no items, since the channel already shows it. A branch whose copies were
   * deleted is a `RouterError` with code `branch_unavailable`. `signal` abandons the read.
   */
  async branch(
    response: ResponseRef,
    options: { limit?: number; cursor?: string; signal?: AbortSignal } = {},
  ): Promise<Schemas['BranchMessagePage']> {
    return this.client.get(
      '/v1/agents/sessions/{id}/responses/{response_id}/branch',
      {
        path: {
          id: this.sessionId,
          response_id: recorded(response, 'read the branch of'),
        },
        query: { limit: options.limit, cursor: options.cursor },
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
  }

  /** Every message of a hidden branch, oldest first, fetching a page at a time. See `branch`. */
  async *unwindBranch(
    response: ResponseRef,
    options: { limit?: number; signal?: AbortSignal } = {},
  ): AsyncGenerator<Schemas['BranchMessage']> {
    let cursor: string | undefined;
    while (true) {
      const page = await this.branch(response, {
        ...options,
        ...(cursor ? { cursor } : {}),
      });
      yield* page.items;
      if (page.active || !page.has_more || !page.next_cursor) {
        return;
      }
      cursor = page.next_cursor;
    }
  }

  /**
   * Makes the hidden branch of `response` the conversation again: call it before asking
   * anything while a hidden branch is shown. The branch on the conversation from where the two
   * part is hidden and kept, and this one is sent again, ending at the newest response under
   * `response`, as new messages with new ids that carry `custom.resent_from` and fire
   * `message.new` again. A branch already on the conversation changes nothing
   * (`already_active`), so a retry is safe. The session's channel drops what was hidden as
   * `regenerate` does.
   *
   * At most 100 messages are sent again; a longer branch is a `RouterError` with code
   * `branch_too_long`, and a conversation with no room for another hidden range
   * `branch_limit_reached`.
   */
  async activate(response: ResponseRef): Promise<Schemas['ActivatedBranch']> {
    const responseId = recorded(response, 'activated');
    const rewound = this.branching?.();
    const activated = await this.client.post(
      '/v1/agents/sessions/{id}/responses/{response_id}/activate',
      {
        path: { id: this.sessionId, response_id: responseId },
        // Activating what is already active changes nothing, so asking again is safe.
        idempotent: true,
      },
    );
    rewound?.(activated.rewound_to);
    return activated;
  }

  /** A regenerate without text, an edit with it. */
  private async replace(
    response: ResponseRef,
    text: string,
    options: BranchResponseOptions,
  ): Promise<AgentResponse> {
    const replaces = recorded(response, text ? 'edited' : 'regenerated');
    const rewound = this.branching?.();
    const created = await createResponse(
      this.client,
      this.sessionId,
      text,
      { ...options, replaces },
      { watch: this.watch },
    );
    rewound?.(created.created.rewound_to);
    return created;
  }
}

/** The id of the response `ref` names, or the empty string for one that was never recorded. */
function responseIdOf(ref: ResponseRef): string {
  return typeof ref === 'string'
    ? ref
    : 'response_id' in ref
      ? ref.response_id
      : ref.id;
}

/** The id of a response that has one, or the error saying a response with none cannot be `done`. */
function recorded(ref: ResponseRef, done: string): string {
  const id = responseIdOf(ref);
  if (!id) {
    throw new ConfigurationError(
      `a response that was never recorded cannot be ${done}: a session that records nothing hands back no id`,
    );
  }
  return id;
}
