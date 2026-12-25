import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { checkTeam } from '../../backend/categories.js';
import { ConfigurationError, NoCallError } from '../../errors/index.js';
import { Responses } from '../../session/responses/responses.js';
import { Session } from '../../session/session.js';
import {
  type AttachOptions,
  type ForkOptions,
  type SessionOptions,
} from '../../session/types.js';
import type {
  CreateSessionOptions,
  SessionQuery,
  SessionSearch,
} from './types.js';

/**
 * An agent's conversations: the one being held and the ones that were.
 *
 * `query` filters, sorts and pages; `search` reads the words a caller titled and described
 * their conversations with, best match first, narrowed by the same filter.
 */
export class Sessions {
  private readonly client: StreamAgents;
  /** The agent every call here is about, which is what makes this the agent's sessions. */
  private readonly agent: string;

  constructor(client: StreamAgents, agent: string) {
    this.client = client;
    this.agent = agent;
  }

  /**
   * Opens a conversation and starts watching it.
   *
   * It resolves once the backend is holding the conversation, so a session that has opened
   * is one that is already listening. Without `start_voice` it is held in writing, which is
   * what the resource surface is mostly for: a conversation somebody comes back to.
   *
   * Opened from a page, the session is in the device's own zone unless `timezone` says
   * otherwise.
   */
  async create(options: CreateSessionOptions = {}): Promise<Session> {
    const {
      tools,
      interim,
      decisions,
      watch,
      reconnect,
      modelOverwrites,
      timezone,
      memory,
      returnUrl,
      team,
      ...rest
    } = options;
    const zone = timezone ?? deviceTimezone();
    const request: Schemas['CreateSessionRequest'] = {
      agent: this.agent,
      ...rest,
      ...(modelOverwrites ? { model_overwrites: modelOverwrites } : {}),
      ...(zone ? { timezone: zone } : {}),
      ...(memory ? { memory: this.memoryOf(memory) } : {}),
      ...(returnUrl ? { return_url: returnUrl } : {}),
      ...(team ? { team: checkTeam(team) } : {}),
    };
    return Session.open(
      this.client,
      request,
      watching({ tools, interim, decisions, watch, reconnect }),
    );
  }

  /**
   * Carries on a conversation held in writing, by the id of the session it was held in, and
   * starts watching it. One that ended is reopened with what was said in it, the tools its
   * caller declared and the `tool_timeout_ms` it ran with.
   *
   * The `tools` declared here and `tool_timeout_ms` are written over those. A conversation
   * still running takes `tool_timeout_ms` at once and keeps its tools until it ends: the tools
   * given then are not offered to its model. Unwatched (`watch: false`), nothing here runs a
   * tool, so none is declared, and only a `tool_timeout_ms` asks the router to carry it on;
   * otherwise it is read as it is. Needs a router that has `resumeSession`.
   *
   * With `start: false` it returns once the session is read, before anything carries it on:
   * `session.start()` declares the tools and `tool_timeout_ms` given here and opens the socket,
   * so the conversation's channel can be read while the router carries it on.
   */
  async attach(id: string, options: AttachOptions = {}): Promise<Session> {
    const client = this.client.forSession();
    const { tool_timeout_ms, start, ...rest } = options;
    // Unwatched, no tool is run here, so none is declared.
    const declared = rest.watch === false ? [] : (rest.tools?.declared() ?? []);
    // With nothing to say, the conversation is read as it is, which a call that kept no
    // conversation can be too. No declared tools leaves the ones it has: another watcher may
    // run them.
    const resume: Schemas['ResumeSessionRequest'] | undefined =
      tool_timeout_ms === undefined && declared.length === 0
        ? undefined
        : {
            ...(tool_timeout_ms === undefined ? {} : { tool_timeout_ms }),
            ...(declared.length > 0 ? { tools: declared } : {}),
          };
    // The resume POST carries the conversation on before it answers, which for one that ended
    // takes seconds: not started, it is sent by `start()`, so this returns at once. Unwatched,
    // there is nothing to start, so `start` is ignored and it is sent here.
    if (start === false && rest.watch !== false) {
      return Session.unstarted(
        client,
        await this.get(id),
        watching(rest),
        resume,
      );
    }
    const resumed = resume
      ? await client.post('/v1/agents/sessions/{id}/resume', {
          path: { id },
          body: resume,
        })
      : await this.get(id);
    return Session.watching(client, resumed, watching(rest));
  }

  /** `attach`, under the name the Swift and Kotlin SDKs give it. */
  resume(id: string, options: AttachOptions = {}): Promise<Session> {
    return this.attach(id, options);
  }

  /**
   * The agent's conversations, the ones that ended included: by default the one the agent
   * answered last comes first.
   *
   * ```ts
   * const page = await agent.sessions.query({
   *   filter: { $or: [{ project_id: "health" }, { project_id: "billing" }] },
   *   sort: [{ field: "pinned" }, { field: "last_message_at" }],
   * });
   * ```
   *
   * What comes back are the rows rather than live handles: reading a conversation back is
   * not the same as holding one, and most of these are over. `responses` reads the turns of
   * one, and `attach` carries one on. A `cursor` is only good with the sort it came from.
   */
  query(query: SessionQuery = {}): Promise<Schemas['SessionPage']> {
    return this.client.post('/v1/agents/sessions/query', {
      body: this.queryOf(query),
    });
  }

  /**
   * Finds a conversation by what it was called, best match first.
   *
   * It reads the title, the description, the project and the agent name. The filter narrows
   * it as it narrows a query, and must not carry a `text` of its own. Nothing about an
   * incognito session is searchable, because nothing about it was written down.
   */
  async search(
    text: string,
    search: SessionSearch = {},
  ): Promise<Schemas['SessionPage']> {
    if (search.filter?.text !== undefined) {
      throw new ConfigurationError(
        "search sets the filter's text itself: leave text out of the filter",
      );
    }
    if ('sort' in search && (search as SessionQuery).sort !== undefined) {
      throw new ConfigurationError(
        'search takes no sort: a text search is ordered by relevance',
      );
    }
    const { filter, limit, cursor } = search;
    return this.client.post('/v1/agents/sessions/query', {
      body: this.queryOf({
        filter: { ...filter, text: { $q: text } },
        ...(limit === undefined ? {} : { limit }),
        ...(cursor === undefined ? {} : { cursor }),
      }),
    });
  }

  /**
   * The turns of a conversation this process is not holding, and what each was made of.
   *
   * Which is most of them: a page rendering a conversation from last week has its id and no
   * session. The same thing a held session offers as `session.responses`, so what renders a
   * live conversation renders an old one.
   */
  responses(id: string): Responses {
    return new Responses(this.client, id);
  }

  /** One conversation, whether or not it is still being held. */
  get(id: string): Promise<Schemas['Session']> {
    return this.client.get('/v1/agents/sessions/{id}', { path: { id } });
  }

  /**
   * Renames, relabels, pins or unpins a conversation this process is not holding, running or
   * ended, and answers it as it now is. A field left out is left as it is; `custom` replaces
   * the labels whole; `pinned` sets or clears its `pinned_at`. `session.update` does the same
   * for one that is held.
   */
  update(
    id: string,
    changes: Schemas['UpdateSessionRequest'],
  ): Promise<Schemas['Session']> {
    return this.client.patch('/v1/agents/sessions/{id}', {
      path: { id },
      body: changes,
    });
  }

  /**
   * Pins a conversation, which a query sorted by `pinned` lists first, and answers it with
   * its `pinned_at`. It moves nothing else, and one already pinned keeps the time it was first
   * pinned. A person may pin their own; an incognito session cannot be pinned.
   */
  pin(id: string): Promise<Schemas['Session']> {
    return this.update(id, { pinned: true });
  }

  /** Unpins a conversation, and answers it without a `pinned_at`. */
  unpin(id: string): Promise<Schemas['Session']> {
    return this.update(id, { pinned: false });
  }

  /**
   * Has the agent join a conversation's call, `agent:<session id>`, and carry it on there.
   * Starting voice that is already on does nothing.
   */
  startVoice(id: string): Promise<Schemas['Session']> {
    return this.client.post('/v1/agents/sessions/{id}/voice', { path: { id } });
  }

  /**
   * Takes the agent off a conversation's call and carries it on in writing. Stopping voice
   * that is off does nothing.
   */
  stopVoice(id: string): Promise<Schemas['Session']> {
    return this.client.delete('/v1/agents/sessions/{id}/voice', {
      path: { id },
    });
  }

  /**
   * Stops a conversation, which is how the agent leaves. What it recorded and remembered is
   * kept; `delete` takes it away.
   */
  async close(id: string): Promise<void> {
    await this.client.post('/v1/agents/sessions/{id}/stop', { path: { id } });
  }

  /**
   * Continues a conversation as a new one, leaving the parent as it was, and starts watching
   * the fork. `session.fork` does the same for one that is held, and passes its tools on.
   */
  async fork(id: string, options: ForkOptions = {}): Promise<Session> {
    const client = this.client.forSession();
    const {
      tools,
      interim,
      decisions,
      watch,
      reconnect,
      modelOverwrites,
      ...rest
    } = options;
    const forked = await client.post('/v1/agents/sessions/{id}/fork', {
      path: { id },
      body: {
        ...rest,
        ...(modelOverwrites ? { model_overwrites: modelOverwrites } : {}),
      },
    });
    return Session.startWatching(
      client,
      forked,
      watching({ tools, interim, decisions, watch, reconnect }),
    );
  }

  /**
   * Deletes a conversation, running or ended: it is stopped, and its turns and what it
   * remembered are deleted with it. The user's other memories are kept.
   */
  delete(id: string): Promise<void> {
    return this.client.delete('/v1/agents/sessions/{id}', { path: { id } });
  }

  /**
   * Deletes what one conversation remembered, running or ended, and leaves the rest of the
   * user's memories alone. Server side only.
   */
  deleteMemories(id: string): Promise<void> {
    return this.client.delete('/v1/agents/sessions/{id}/memories', {
      path: { id },
    });
  }

  /**
   * What one conversation's models read and wrote, per model, with the prompt split into
   * instructions, messages, tool definitions, tool use, images and video. Unlike the session's
   * `usage` it is answered while the conversation runs. Server side only.
   */
  tokens(id: string): Promise<Schemas['CallTokens']> {
    return this.client.get('/v1/agents/sessions/{id}/tokens', { path: { id } });
  }

  /**
   * The exchanges of a session's newest call, with what was said in each and how long the
   * answer took to start, its transcription, model and voice timings kept apart. The timings
   * are kept for an hour. Server side only.
   *
   * A session starts a new call each time voice is started or stopped on it, so the session's
   * id is not a call's: this reads the newest call's, and fails with `NoCallError` when the
   * session has none.
   */
  async timeline(id: string): Promise<readonly Schemas['TimelineEntry'][]> {
    const call = await this.newestCall(id);
    return this.client.get('/v1/agents/calls/{id}/timeline', {
      path: { id: call },
    });
  }

  /**
   * What a session's newest call decided, oldest first: why the agent waited rather than
   * answering, why it read something as not meant for it, why it stopped mid-sentence. They
   * are kept for an hour. Server side only; `NoCallError` when the session has no call.
   */
  async decisions(id: string): Promise<readonly Schemas['CallEvent'][]> {
    const call = await this.newestCall(id);
    return this.client.get('/v1/agents/calls/{id}/events', {
      path: { id: call },
    });
  }

  /** The id of the session's newest call: the router lists a session's calls newest first. */
  private async newestCall(id: string): Promise<string> {
    const calls = await this.client.get('/v1/agents/calls', {
      query: { session_id: id, limit: 1 },
    });
    const newest = calls[0]?.id;
    if (!newest) {
      throw new NoCallError(id);
    }
    return newest;
  }

  private memoryOf(memory: Schemas['SessionMemory']): Schemas['SessionMemory'] {
    return memoryFor(this.client, memory);
  }

  /**
   * The query as it is sent, with the agent's own name always the filter's top-level `agent`.
   * The caller's filter is copied rather than wrapped in an `$and`, because `text` and
   * `user_id` have to stay at the top level.
   */
  private queryOf(query: SessionQuery): Schemas['SessionQuery'] {
    return {
      filter: { ...query.filter, agent: this.agent },
      ...(query.sort ? { sort: query.sort } : {}),
      ...(query.limit ? { limit: query.limit } : {}),
      ...(query.cursor ? { cursor: query.cursor } : {}),
    };
  }
}

/**
 * The memory to open a session with.
 *
 * A device sends no `user_id`: the router refuses it and uses the user in the device's token. A backend may
 * name any of its users. When it names none, this function sends the user the backend acts for, or the
 * backend's own user.
 */
function memoryFor(
  client: StreamAgents,
  memory: Schemas['SessionMemory'],
): Schemas['SessionMemory'] {
  const backend = client.backend;
  const { user_id: named, ...sent } = memory;
  if (!backend.serverSide) {
    return sent;
  }
  if (!memory.enabled) {
    return memory;
  }
  const user = named || backend.actsFor || backend.userId;
  if (!user) {
    throw new ConfigurationError(
      'memory is remembered for a user: on a server, name user_id',
    );
  }
  return { ...sent, user_id: user };
}

/**
 * The zone this device is in, or the empty string when there is none to trust.
 *
 * Only a page has one: there the code runs on the person's own device, so the zone the browser
 * reports is theirs. Anywhere else it is the zone of whatever machine the code runs on, often
 * a server's UTC, and sending it for a verified user would store it as theirs.
 *
 * What the browser reports is sent only when it reads as a zone name, `UTC` or one with a
 * slash in it, and never `Etc/Unknown`, which is what ICU says when it could not tell. A
 * zone the router does not know fails the session, and a default the app never chose must
 * not be what fails it.
 */
function deviceTimezone(): string {
  if ((globalThis as { document?: unknown }).document === undefined) {
    return '';
  }
  let zone: unknown;
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
  if (typeof zone !== 'string' || zone === 'Etc/Unknown') {
    return '';
  }
  return zone === 'UTC' || zone.includes('/') ? zone : '';
}

/** How a session is watched, with what was left out left out. */
function watching(options: {
  tools?: SessionOptions['tools'] | undefined;
  interim?: boolean | undefined;
  decisions?: boolean | undefined;
  watch?: boolean | undefined;
  reconnect?: SessionOptions['reconnect'] | undefined;
}): SessionOptions {
  const { tools, interim, decisions, watch, reconnect } = options;
  return {
    ...(tools ? { tools } : {}),
    ...(interim === undefined ? {} : { interim }),
    ...(decisions === undefined ? {} : { decisions }),
    ...(watch === undefined ? {} : { watch }),
    ...(reconnect === undefined ? {} : { reconnect }),
  };
}
