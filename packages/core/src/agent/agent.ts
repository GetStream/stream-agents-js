import { StreamAgents } from '../client/client.js';
import { type Schemas } from '../client/client.js';
import { Dispatch } from './dispatch/dispatch.js';
import { DEFAULT_CALL_TYPE, Edge } from './edge.js';
import {
  ConfigurationError,
  EventsOverrunError,
  RouterError,
  SocketClosedError,
} from '../errors/index.js';
import { agentsLoggerSystem } from '../logger.js';
import { checkVoicemail, OutboundCall } from '../resources/phone.js';
import { Session } from '../session/session.js';
import { type AttachOptions, type SessionOptions } from '../session/types.js';
import { isLive } from '../session/fold/is-live.js';
import { Tools } from '../tools/tools.js';
import type { InboundCall, InboundMessage } from './inbound.js';
import {
  declaredRequest,
  fingerprint,
  greetingOf,
  skillRequest,
  validate,
} from './sync.js';
import type {
  AgentOptions,
  CallOptions,
  ChatOptions,
  ConnectorDeclaration,
  Folder,
  Harness,
  Pipeline,
  StartCallOptions,
  WaitForCallOptions,
} from './types.js';
import { userIdOf } from './user-id.js';

const logger = agentsLoggerSystem.getLogger('agents:dispatch');

/** The memory filter key naming who the memories are about. Everything else narrows recall. */
export const USER_KEY = 'user_id';

/** What `connection` says for a user connection, where each user signs in with their own account. */
const USER_CONNECTION = 'user';

/**
 * A configured agent, before and between the calls it holds.
 *
 * An agent here is configuration and function calling. The conversation itself — joining
 * the call, hearing the caller, answering and speaking — happens in the backend, and what
 * arrives here are the events saying so.
 */
export class Agent {
  readonly name: string;
  /** The system prompt, without the UI agent.yaml's `ui:` teaches, which syncs apart. */
  readonly instructions: string;
  readonly userId: string;
  readonly tools: Tools;
  readonly client: StreamAgents;

  private readonly options: AgentOptions;
  private readonly folder: Folder | undefined;
  private readonly harness: Harness | undefined;
  private edgeImpl: Edge | undefined;
  /** `pipeline.config` resolved to the id the backend wants, looked up once. */
  private configId: string | undefined;

  constructor(options: AgentOptions = {}) {
    this.options = options;
    this.folder = options.folder;

    this.name = options.name || this.folder?.name || '';
    if (!this.name) {
      throw new ConfigurationError('an agent needs a name');
    }
    this.instructions = options.instructions || this.folder?.instructions || '';

    // A directory's skills are folded in here, so everything downstream reads one harness.
    const declared = options.harness;
    const fromFolder = this.folder?.skills ?? [];
    if (declared && declared.skills === undefined && fromFolder.length > 0) {
      this.harness = { ...declared, skills: fromFolder };
    } else if (!declared && fromFolder.length > 0) {
      this.harness = { skills: fromFolder };
    } else {
      this.harness = declared;
    }
    validate(this.harness);

    this.userId = options.userId || userIdOf(this.name);
    this.tools = options.tools ?? new Tools();
    this.client =
      options.client instanceof StreamAgents
        ? options.client
        : new StreamAgents(options.client ?? {});
    this.edgeImpl = options.edge;
  }

  /** The guardrail policy the backend screens turns against. */
  get guardrail(): string {
    return this.options.guardrail || this.folder?.guardrail || '';
  }

  /** Signs the link a person opens to join a session's call, built from the environment when needed. */
  get edge(): Edge {
    this.edgeImpl ??= new Edge();
    return this.edgeImpl;
  }

  /**
   * Holds a conversation on the session's own call, `agent:<session id>`.
   *
   * It resolves once the backend is in the call, so an agent that has joined is one that is
   * already listening. `session.voice.stop()` carries the conversation on in writing.
   */
  join(options: ChatOptions = {}): Promise<Session> {
    const { agentId, ...rest } = options;
    return this.open(
      { start_voice: true, ...(agentId ? { agent_id: agentId } : {}) },
      rest,
    );
  }

  /**
   * A link a person can open to join this session's call from a browser and hear the agent.
   *
   * They join as a listener of their own rather than as the agent, so opening it twice puts
   * two people in the call instead of taking the first one's place.
   */
  async monitorURL(session: Session): Promise<string> {
    if (!session.state.getLatestValue().isOnCall) {
      throw new ConfigurationError(
        'a conversation held in writing has no call to watch',
      );
    }
    return this.edge.monitorURLFor(
      { id: session.id, type: DEFAULT_CALL_TYPE },
      { id: `monitor-${session.id}`, name: 'Monitor' },
    );
  }

  /**
   * Holds the conversation in writing rather than on a call.
   *
   * No call is joined, nothing is transcribed and nothing is spoken until
   * `session.voice.start()`. Everything between hearing a question and answering it is
   * unchanged: the same instructions, the same skills handed to the same slower model, the
   * same knowledge base.
   */
  chat(options: ChatOptions = {}): Promise<Session> {
    const { agentId, ...rest } = options;
    return this.open(agentId ? { agent_id: agentId } : {}, rest);
  }

  /**
   * Carries on a conversation held in writing, by the id of the session it was held in, and
   * starts watching it. One that ended is reopened with what was said in it.
   */
  attach(id: string, options: AttachOptions = {}): Promise<Session> {
    return this.client
      .agent(this.name)
      .sessions.attach(id, { tools: this.tools, ...options });
  }

  /** `attach`, under the name the Swift and Kotlin SDKs give it. */
  resume(id: string, options: AttachOptions = {}): Promise<Session> {
    return this.attach(id, options);
  }

  /**
   * Answers a call that arrived on the dispatch socket.
   *
   * Somebody rang a number and the router put them in the call of the session it names, so
   * that session is opened here with voice on. The number they reached is carried into it,
   * which is what lets the agent transfer them.
   */
  async answer(call: InboundCall, options: CallOptions = {}): Promise<Session> {
    if (!call.sessionId) {
      throw new ConfigurationError(
        'the call names no session; attach its number again',
      );
    }
    return this.open(
      {
        id: call.sessionId,
        start_voice: true,
        ...(call.calledNumber ? { phone: { number: call.calledNumber } } : {}),
      },
      options,
    );
  }

  /**
   * Answers a message written to an agent that is not running.
   *
   * The reply is written as the agent the message was addressed to, so whoever wrote it is
   * already reading the answer as it is generated.
   */
  reply(message: InboundMessage, options: CallOptions = {}): Promise<Session> {
    return this.chat({ ...options, agentId: message.agentId });
  }

  /**
   * Rings somebody and holds the conversation when they answer.
   *
   * The agent placed this call, so it is told it is navigating: recordings are let finish
   * and menus are answered rather than talked over.
   *
   * It returns the call, not the session. The session is in `call.session`. With the call, the
   * server can press keys or transfer the call.
   *
   * With `voicemail`, the agent hangs up or leaves a message when a machine answers.
   * `startCall` refuses a blank or too long message before it places the call. It also refuses
   * `leave_message` with a speech-to-speech `pipeline.sts`. When only the agent's own config is
   * speech to speech, the router refuses `leave_message` after the phone rings.
   */
  async startCall(
    from: string,
    to: string,
    options: StartCallOptions = {},
  ): Promise<OutboundCall> {
    const { voicemail, ringTimeout, initialDigits, custom, ...holding } =
      options;
    if (voicemail !== undefined) {
      checkVoicemail(voicemail, Boolean(this.options.pipeline?.sts));
    }

    // The session request is built first: resolving the agent config can fail, and then no
    // phone rings for a session that cannot open.
    const prepared = await this.sessionRequest(
      { start_voice: true, navigating: true },
      holding,
    );

    // Placing the call makes its own routing rule pinned to the call of the session it names,
    // so the answered leg arrives in the call this agent is about to join. Attaching the
    // number first would be a second rule for the same number.
    const placed = await this.client.phone.calls.create({
      from,
      to,
      ringTimeout,
      initialDigits,
      custom,
      detectVoicemail: voicemail !== undefined,
      tags: this.options.costTracking,
    });
    if (!placed.sessionId) {
      // Answered, and the call placed: not the status 0 of a request that never arrived, which a
      // caller would retry, ringing the person a second time.
      throw new RouterError(
        200,
        'startCall',
        'the router placed the call for no session',
        { code: 'no_session' },
      );
    }

    const session = await Session.open(
      this.client,
      {
        ...prepared.request,
        id: placed.sessionId,
        phone: {
          number: from,
          vendor_call_id: placed.vendorCallId,
          ...(placed.vendor ? { vendor: placed.vendor } : {}),
          ...(voicemail ? { voicemail } : {}),
        },
      },
      prepared.options,
    );
    return new OutboundCall(
      this.client,
      placed,
      session,
      this.options.costTracking,
    );
  }

  /**
   * Answers the next call to a number.
   *
   * The number is attached, so every caller lands in a call of their own, and this waits for
   * the router to hand the next one over, then until the caller says something. The session
   * it returns is the conversation with whoever that was, from their second sentence: the
   * one that unblocked this is read here and does not arrive again on `events`.
   *
   * A number on your own SIP trunk needs the login attaching it returns set at the carrier, and
   * its password comes only once: take it in `onAttached`.
   *
   * For more than one call at a time, wait on the dispatch socket instead.
   */
  async waitForCall(
    number: string,
    options: WaitForCallOptions = {},
  ): Promise<Session> {
    if (!number) {
      throw new ConfigurationError('there is no number to answer on');
    }

    const { onAttached, ...holding } = options;
    const attached = await this.client.post('/v1/phone/numbers/{e164}/attach', {
      path: { e164: number },
      body: {},
    });
    if (!onAttached && attached.sip_password) {
      logger.warn(
        'attaching the number returned the SIP login its carrier signs in with, which is not returned again: pass waitForCall an onAttached that saves it',
      );
    }

    // Runs beside the wait rather than before it: the number can ring as soon as the carrier has
    // the login, and the router refuses a call that no worker is there to take.
    const handedOver = (async () => onAttached?.(attached))();
    const refused = new Promise<never>((_, reject) => {
      handedOver.catch(reject);
    });

    const dispatch = new Dispatch({ client: this.client, capacity: 1 });
    let arrived: (call: InboundCall) => void = () => undefined;
    const ringing = new Promise<InboundCall>((resolve) => {
      arrived = resolve;
    });
    let taken = false;
    dispatch.onCall(async (call) => {
      if (call.calledNumber !== number) {
        throw new Error(
          `this agent is waiting on ${number}, not ${call.calledNumber}`,
        );
      }
      if (taken) {
        throw new Error('this agent is already answering a call');
      }
      taken = true;
      await handedOver;
      arrived(call);
    });
    const running = dispatch.run();
    const stopped = running.then(() => {
      throw new SocketClosedError(
        'the router stopped handing over calls before anybody rang',
      );
    });
    // Stopping after the call arrived ends `run` too, which is not a failure.
    stopped.catch(() => undefined);
    let call: InboundCall;
    try {
      call = await Promise.race([ringing, stopped, refused]);
    } finally {
      dispatch.stop();
      // The password comes only once, so a wait that failed still lets it be saved.
      await handedOver;
    }
    await running;

    const session = await this.answer(call, holding);
    // A reader that fell behind may have missed the caller's first words, which the session's
    // own transcript keeps; while they have not spoken, it reads again from now.
    const spoke = () =>
      session.state
        .getLatestValue()
        .turns.some((turn) => turn.speaker === 'participant');
    while (isLive(session.state.getLatestValue())) {
      try {
        for await (const event of session.events()) {
          if (event.kind === 'heard') {
            return session;
          }
        }
        break;
      } catch (cause) {
        if (!(cause instanceof EventsOverrunError)) {
          throw cause;
        }
        if (spoke()) {
          return session;
        }
      }
    }
    await session.close();
    throw new SocketClosedError(
      'the call ended before the caller said anything',
    );
  }

  /**
   * Stores the agent in the backend: its instructions, guardrail, harness, skills,
   * knowledge and simulations, and the models it was declared with.
   *
   * A config is what a session can be created from by name, so the things worth deciding
   * once are decided once. It is one request, and it carries a fingerprint of everything
   * in it, so syncing on every startup does nothing when nothing has changed. A setting
   * left out leaves whatever is stored, so a model chosen in the dashboard survives a sync
   * that says nothing about it.
   *
   * What the directory's agent.yaml declares goes with it, under whatever the code set.
   * A directory read by `loadFolder` records the fingerprint in `.agent_sync`, and a sync of
   * one nothing has touched since only reads the stored config back.
   *
   * Server side only: how an agent is configured is not a browser's to rewrite.
   */
  async sync(): Promise<Schemas['SyncAgentResult']> {
    const pipeline = this.options.pipeline ?? {};
    const declared = this.folder?.settings ?? {};
    const skills = this.harness?.skills ?? this.folder?.skills ?? [];
    const harness = this.harness?.name ?? declared.harness;
    const thinking = this.harness?.subagents?.['default'] ?? declared.subagent;
    const sandbox = this.harness?.vm?.provider ?? declared.sandbox;
    const simulations = this.folder?.simulations;
    const tags = { ...declared.tags, ...this.options.costTracking };
    const pages = this.folder?.knowledgeURLs ?? [];
    const uiInstructions = this.folder?.uiInstructions;

    const body: Omit<Schemas['SyncAgentRequest'], 'hash'> = {
      name: this.name,
      ...(this.instructions ? { instructions: this.instructions } : {}),
      // Left out without a ui:, so a directory with none keeps the fingerprint it had before
      // the UI was synced apart from the instructions.
      ...(uiInstructions ? { ui_instructions: uiInstructions } : {}),
      ...(this.guardrail ? { guardrail: this.guardrail } : {}),
      // config_id is the config these belong to, and the config is written by this same
      // request, so the router fills it in from what it just stored.
      ...(skills.length > 0
        ? {
            skills: skills.map((skill) => ({
              ...skillRequest(skill),
              config_id: '',
            })),
          }
        : {}),
      ...(this.folder?.knowledge.length
        ? { knowledge: this.folder.knowledge }
        : {}),
      ...(pages.length > 0 ? { knowledge_urls: pages } : {}),
      // Sent whenever there is a simulations/, empty included, since the router makes the
      // stored ones exactly this list.
      ...(simulations ? { simulations } : {}),
      ...declaredRequest(declared),
      ...(pipeline.llm ? { llm: pipeline.llm } : {}),
      ...(pipeline.stt ? { stt: pipeline.stt } : {}),
      ...(pipeline.tts ? { tts: pipeline.tts } : {}),
      ...(pipeline.sts ? { sts: pipeline.sts } : {}),
      ...(pipeline.voice ? { voice: pipeline.voice } : {}),
      ...greetingOf(pipeline),
      ...(pipeline.video ? { video: pipeline.video } : {}),
      ...(harness ? { harness } : {}),
      ...(thinking ? { subagent: thinking } : {}),
      ...(sandbox ? { sandbox } : {}),
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
    };

    // The connectors as declared rather than as resolved, so an unchanged directory lists no
    // connections.
    const hash = await fingerprint(
      declared.connectors ? { ...body, connectors: declared.connectors } : body,
    );
    const stamp = this.folder?.stamp;
    if (stamp && (await stamp.read()) === hash) {
      const [stored] = await this.client.get('/v1/agents/configs', {
        query: { name: this.name },
      });
      // A config deleted since the stamp was written is synced again rather than trusted. So
      // is one missing the UI the stamp covers: a router older than ui_instructions takes the
      // sync and drops them, which the stamp cannot tell.
      if (
        stored?.name === this.name &&
        stored.sync_hash === hash &&
        (!uiInstructions || Boolean(stored.ui_instructions))
      ) {
        return { unchanged: true, config: stored };
      }
    }

    const connectors =
      declared.connectors && (await this.bindings(declared.connectors));
    const result = await this.client.post('/v1/agents/sync', {
      body: { ...body, ...(connectors ? { connectors } : {}), hash },
    });
    if (uiInstructions && !result.config.ui_instructions) {
      // A router older than ui_instructions took the sync and dropped them. The UI is synced
      // in the instructions instead, as it was before, so the agent keeps it. Its own
      // fingerprint, and no stamp, so the next sync asks again and moves the UI apart once
      // the router knows the field.
      const { ui_instructions: _dropped, ...rest } = body;
      const joined = {
        ...rest,
        instructions: rest.instructions
          ? `${rest.instructions}\n\n${uiInstructions}`
          : uiInstructions,
      };
      const joinedHash = await fingerprint(
        declared.connectors
          ? { ...joined, connectors: declared.connectors }
          : joined,
      );
      return await this.client.post('/v1/agents/sync', {
        body: {
          ...joined,
          ...(connectors ? { connectors } : {}),
          hash: joinedHash,
        },
      });
    }
    await stamp?.write(hash);
    return result;
  }

  /** The connectors agent.yaml names, in the shape the sync takes. */
  private async bindings(
    declared: ConnectorDeclaration[],
  ): Promise<Schemas['AgentConnectorBinding'][]> {
    const bindings: Schemas['AgentConnectorBinding'][] = [];
    for (const entry of declared) {
      const connectorId = entry.connector || entry.name;
      bindings.push({
        name: entry.name,
        connector_id: connectorId,
        tools: [],
        tool_patterns: entry.tools ?? ['*'],
        ...(entry.required === undefined ? {} : { required: entry.required }),
        ...(entry.sandbox ? { sandbox: true } : {}),
        ...(entry.requireApproval === undefined
          ? {}
          : { require_approval: entry.requireApproval }),
        connection:
          entry.connection === undefined || entry.connection === USER_CONNECTION
            ? { type: 'session' }
            : {
                type: 'fixed',
                connection_id: await this.fixedConnection(
                  entry.name,
                  connectorId,
                  entry.connection,
                ),
              },
      });
    }
    return bindings;
  }

  /**
   * The app connection a connector entry names, by id or by the one label that matches. An
   * id wins over a label, so every page is read first: a label is only unique once the list
   * ends.
   */
  private async fixedConnection(
    name: string,
    connectorId: string,
    token: string,
  ): Promise<string> {
    const connections: Schemas['Connection'][] = [];
    const asked = new Set<string>();
    let cursor = '';
    while (!asked.has(cursor)) {
      asked.add(cursor);
      const page = await this.client.get('/v1/agents/connections', {
        query: {
          owner_type: 'app',
          connector_id: connectorId,
          ...(cursor ? { cursor } : {}),
        },
      });
      connections.push(...(page.items ?? []));
      if (!page.next_cursor) {
        break;
      }
      cursor = page.next_cursor;
    }

    const byId = connections.find((connection) => connection.id === token);
    if (byId?.id) {
      return byId.id;
    }
    const labelled = connections.filter(
      (connection) => connection.id && connection.label === token,
    );
    if (labelled.length === 1) {
      return labelled[0]?.id as string;
    }
    throw new ConfigurationError(
      labelled.length === 0
        ? `connector ${JSON.stringify(name)}: no app connection with id or label ${JSON.stringify(token)}`
        : `connector ${JSON.stringify(name)}: ${JSON.stringify(token)} matches ${labelled.length} app connections`,
    );
  }

  /**
   * Renders the agent's configuration into a session and opens it. The call's own zone wins
   * over the agent's, and neither set sends none.
   */
  private async open(
    call: Schemas['CreateSessionRequest'],
    options: CallOptions,
  ): Promise<Session> {
    const prepared = await this.sessionRequest(call, options);
    return Session.open(this.client, prepared.request, prepared.options);
  }

  private async sessionRequest(
    call: Schemas['CreateSessionRequest'],
    options: CallOptions,
  ): Promise<{
    request: Schemas['CreateSessionRequest'];
    options: SessionOptions;
  }> {
    const { timezone, ...watching } = options;
    const pipeline = this.options.pipeline ?? {};
    const zone = timezone || this.options.timezone;
    const request: Schemas['CreateSessionRequest'] = {
      user_id: this.userId,
      user_name: this.name,
      agent_id: this.userId,
      ...(await this.pipelineRequest(pipeline)),
      ...(this.options.costTracking ? { tags: this.options.costTracking } : {}),
      ...this.memoryRequest(),
      ...(zone ? { timezone: zone } : {}),
      ...call,
    };
    return { request, options: { tools: this.tools, ...watching } };
  }

  private async pipelineRequest(
    pipeline: Pipeline,
  ): Promise<Partial<Schemas['CreateSessionRequest']>> {
    return {
      ...(pipeline.llm ? { llm: pipeline.llm } : {}),
      ...(pipeline.stt ? { stt: pipeline.stt } : {}),
      ...(pipeline.tts ? { tts: pipeline.tts } : {}),
      ...(pipeline.sts ? { sts: pipeline.sts } : {}),
      ...(pipeline.voice ? { voice: pipeline.voice } : {}),
      ...greetingOf(pipeline),
      ...(pipeline.language ? { languages: [pipeline.language] } : {}),
      ...(pipeline.backchannel === undefined
        ? {}
        : { backchannel: pipeline.backchannel }),
      ...(pipeline.maxTokens ? { max_tokens: pipeline.maxTokens } : {}),
      ...(pipeline.toolTimeoutMs
        ? { tool_timeout_ms: pipeline.toolTimeoutMs }
        : {}),
      ...(pipeline.video ? { video: pipeline.video } : {}),
      ...(pipeline.config
        ? { config_id: await this.resolveConfig(pipeline.config) }
        : { agent: this.name }),
    };
  }

  /** Splits the filter into who the memories are about and what narrows them. */
  private memoryRequest(): Partial<Schemas['CreateSessionRequest']> {
    const filter = this.options.memoryFilter;
    if (!filter || Object.keys(filter).length === 0) {
      return {};
    }

    const narrowing: Record<string, string> = {};
    let userId = '';
    for (const [key, value] of Object.entries(filter)) {
      if (key === USER_KEY) {
        userId = value;
        continue;
      }
      narrowing[key] = value;
    }
    return {
      memory: {
        enabled: userId !== '',
        ...(userId ? { user_id: userId } : {}),
        ...(Object.keys(narrowing).length > 0 ? { filter: narrowing } : {}),
      },
    };
  }

  /**
   * Turns a config name into the id the backend looks one up by.
   *
   * A name that matches nothing stored is passed through untouched: it is then either an
   * id, or a mistake the backend is better placed to report than a guess here would be.
   */
  private async resolveConfig(named: string): Promise<string> {
    if (this.configId) {
      return this.configId;
    }
    const stored = await this.client.get('/v1/agents/configs');
    this.configId = stored.find((config) => config.name === named)?.id ?? named;
    return this.configId;
  }
}
