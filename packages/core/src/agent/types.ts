import type { BackendOptions } from '../backend/options.js';
import type { StreamAgents } from '../client/client.js';
import type { Schemas } from '../client/client.js';
import type { Edge } from './edge.js';
import type { Voicemail } from '../resources/phone.js';
import type { SessionOptions } from '../session/types.js';
import type { Tools } from '../tools/tools.js';
import type { UIDeclaration } from '../ui/types.js';
import type { Sandbox } from './sandbox.js';

/**
 * A kind of work worth handing to the slower model.
 *
 * There is nothing behind a skill but a better model and more time. What it declares is the
 * description the fast model chooses by, and the instructions the slow one answers under.
 */
export interface Skill {
  name: string;
  /** The one line the fast model sees. */
  description: string;
  /** The full prompt, which only the subagent sees. */
  instructions: string;
  captureVideo?: boolean;
  /** How long the work may run before it is abandoned. Zero leaves the backend's default. */
  deadlineMs?: number;
  /** The rest of a skill folder beside its SKILL.md, each file's text by its slash path. */
  files?: Record<string, string>;
}

/**
 * What stands between what a caller said and the model that answers them.
 *
 * The loop runs in the backend and is part of the agent's stored config, never of a
 * session: `sync` writes it, and every session created from the config runs it.
 */
export interface Harness {
  /** Which harness the backend runs. Left out is `default`, the only one there is. */
  name?: Schemas['Harness'];
  /** Model targets for the work handed over. The one under `default` runs the skills. */
  subagents?: Record<string, string>;
  /** Where delegated code runs. */
  vm?: Sandbox;
  /** Skills of your own, stored and named by the config in place of the built-in set. */
  skills?: Skill[];
}

/**
 * Which models hold the conversation.
 *
 * Every target is a provider/model name or a capability shortcut such as `llm-fast`;
 * leaving one out takes the backend's default for that modality.
 */
export interface Pipeline {
  /** A stored agent config to start from, named either by its id or by its name. */
  config?: string;
  llm?: string;
  stt?: string;
  tts?: string;
  /** A speech-to-speech target. Naming one means no transcriber or voice is opened. */
  sts?: string;
  /**
   * The voice the agent speaks in: a provider's own voice id, or one of your voices by id or by
   * the name you gave it. Prefix it with `custom:` to mean only yours. A native (sts) agent takes
   * the vendor's own voice name instead.
   */
  voice?: string;
  /** A language hint, which narrows the candidates in every modality. */
  language?: string;
  /** Said on joining without going through the model. Empty waits to be spoken to. */
  greeting?: string;
  /** `exact`, the default, or `variation`, which has the model reword the greeting each call. */
  greetingMode?: Schemas['GreetingMode'];
  /** Murmur while a caller is still talking, the way a person does. */
  backchannel?: boolean;
  maxTokens?: number;
  /**
   * How long the model waits for one of your tools, in milliseconds. Left out, the router waits
   * 30 seconds. A tool's own `timeoutMs` replaces it for that tool.
   */
  toolTimeoutMs?: number;
  video?: Schemas['SessionVideo'];
}

/**
 * What an agent directory's agent.yaml declares: what the agent is called and what it runs
 * on. A setting left out leaves whatever the stored config has.
 */
export interface Declaration {
  name?: string;
  description?: string;
  mode?: Schemas['AgentMode'];
  /**
   * Where the agent's work is done: `us` or `eu` for now. Every model it names needs an instance
   * there, and its knowledge base and sandbox are kept there; the router refuses a sync naming
   * one that has none. Left out, the stored region stays, and a new agent is in `us`.
   */
  region?: string;
  stt?: string;
  tts?: string;
  /** An empty string turns speech-to-speech off, which is different from saying nothing. */
  sts?: string;
  /**
   * The voice the agent speaks in: a provider's own voice id, or one of your voices by id or by
   * the name you gave it. Prefix it with `custom:` to mean only yours. A native (sts) agent takes
   * the vendor's own voice name instead.
   */
  voice?: string;
  llm?: string;
  harness?: Schemas['Harness'];
  /**
   * The agent's role in the app: `agent_moderator` is its moderator, which reviews flagged
   * messages. Only one live agent has a given role. Left out, the stored one stays.
   */
  role?: Schemas['AgentRole'];
  /** The model a voice agent hands its skills to. A text agent runs on its llm alone. */
  subagent?: string;
  search?: string;
  /**
   * What the agent draws pictures with, such as `image-fast`, which offers it `generate_image`.
   * An empty string turns drawing off; left out, the stored one stays.
   */
  image?: string;
  /**
   * How long the model keeps the agent's tools and instructions cached between requests,
   * `5m` or `1h`. Left out, the stored one stays.
   */
  promptCacheTtl?: Schemas['PromptCacheTtl'];
  greeting?: Schemas['Greeting'];
  sandbox?: Schemas['Sandbox'];
  /**
   * How the sandbox is built and what code in it may reach. Outbound network is blocked
   * unless `network` or an allow list opens it.
   */
  sandboxOptions?: Schemas['SandboxOptions'];
  keyterms?: string[];
  tags?: Record<string, string>;
  video?: Schemas['SessionVideo'];
  /**
   * What the agent leaves to this application's own dispatch worker. With `text` enabled
   * the model does not answer what end users write: the worker is handed it, and answers
   * with `dispatch.answer`.
   */
  dispatch?: Schemas['AgentDispatch'];
  /**
   * The connectors whose tools the agent may call. Undefined when agent.yaml says nothing,
   * which leaves the stored bindings; empty when it lists none, which removes them.
   */
  connectors?: ConnectorDeclaration[];
  /**
   * The groups of functions this process registers that the agent may offer, each with how its
   * tools are offered (`loading`) and how long their arguments and results are kept
   * (`output_retention`). A function no group names is never offered. Undefined when agent.yaml
   * says nothing, which leaves the stored groups; empty when it lists none, which removes them.
   */
  tools?: Schemas['ToolGroup'][];
  /**
   * The lines the agent answers on besides its Stream Chat channel, each a number the app
   * connected on the router.
   */
  channels?: Schemas['AgentChannels'];
  /**
   * The Stream Chat channel types the agent answers in besides its own, and whether it answers
   * every message there or only one that mentions it. Undefined leaves the stored list; an empty
   * one removes it.
   */
  chatChannels?: Schemas['AgentChatChannel'][];
  /**
   * The app's other text agents this one may hand work to, each offered to its model as a tool
   * named `tool`. Undefined leaves the stored list; an empty one removes it.
   */
  agents?: Schemas['ChildAgent'][];
  /**
   * What the agent can do on a phone call: end it, press keys, hear the keys the caller presses
   * and transfer them. The router keeps what it stored for a tool left out here, and
   * for `sip_destinations` left out of `transfer`; `loadFolder` fills in the default of each one
   * agent.yaml does not name. Undefined leaves everything stored.
   */
  calls?: Schemas['AgentCalls'];
  /** Whether the agent may schedule tasks for its users, and the bounds on that. */
  scheduling?: Schemas['AgentScheduling'];
  /**
   * Whether the router sends user messages and final assistant replies to Stream Moderation
   * with `force_moderation` enabled. Left out, the stored value stays.
   */
  moderation?: boolean;
  /**
   * The model that controls the agent's floor, and how long a caller may wait once they stop:
   * `model` and `max_wait_ms`, as written. Undefined leaves the stored choice; an empty object
   * is no choice again, which the router's default rules; `{model: "flow-controller"}` keeps
   * the flow controller whatever that default.
   */
  floorControl?: Schemas['FloorControl'];
  /**
   * How many sessions the agent may run at once, and how long a voice session may last and sit
   * idle, in seconds. Undefined leaves the stored limits; an empty object sets every one back to
   * the router's default.
   */
  limits?: Schemas['AgentLimits'];
  /** Declarative UI catalog, component allowlist, portable components, and layout blueprints. */
  ui?: UIDeclaration;
}

/** One connector an agent binds, as agent.yaml names it. */
export interface ConnectorDeclaration {
  /** The alias the model sees its tools under. */
  name: string;
  /** The connector id. Left out means the name. */
  connector?: string;
  /** Tool names or `path.Match` patterns. Left out means every tool. */
  tools?: string[];
  /**
   * `user` for a user connection, where each user signs in with their own account, or the id,
   * or the one label, of an app connection to always use. Left out is a user connection too,
   * sent as `user` is. An app connection labelled `user` is named by its id.
   */
  connection?: string;
  required?: boolean;
  /**
   * Whether code in the agent's sandbox may call the connector's API with the binding's
   * connection. Left out sends no sandbox key.
   */
  sandbox?: boolean;
  /**
   * Tool names or `path.Match` patterns whose every call waits for the session's user to
   * allow it. Left out sends no require_approval key.
   */
  requireApproval?: string[];
}

/**
 * Where a directory records the fingerprint it was last synced under.
 *
 * Handed over by whatever read the directory, so writing `.agent_sync` stays with the code
 * that can reach a filesystem and `sync` stays runnable wherever `fetch` is.
 */
export interface SyncStamp {
  /** The fingerprint last synced, or empty when there is none. */
  read(): Promise<string>;
  write(hash: string): Promise<void>;
}

/** An agent directory, as `loadFolder` from `@stream-io/stream-agents/node` reads one. */
export interface Folder {
  path: string;
  name: string;
  /** What agent.yaml declares. */
  settings?: Declaration;
  instructions: string;
  /**
   * agent.yaml's `ui:` compiled into what teaches the model to answer with UI. Undefined
   * without one. It is synced apart from `instructions`, so a session opened with `ui: false`
   * is not told it.
   */
  uiInstructions?: string;
  guardrail: string;
  skills: Skill[];
  knowledge: { source: string; text: string }[];
  knowledgeURLs: {
    url: string;
    title?: string;
    description?: string;
    refresh_hours?: number;
  }[];
  /**
   * What simulations/*.yaml declare, by file name and then as listed. Undefined when there is
   * no simulations/, which leaves the stored ones alone; empty when it has none, which
   * deletes them.
   */
  simulations?: Schemas['SimulationDeclaration'][];
  /** `.agent_sync`, so a sync of a directory nothing has touched asks the router nothing. */
  stamp?: SyncStamp;
}

export interface AgentOptions {
  /** What the agent is called. It names the stored config and is who it appears as. */
  name?: string;
  /**
   * The system prompt. It reaches the backend with `sync`: a session runs on the stored config's.
   * It takes the place of the folder's instructions.md only: what the folder's agent.yaml `ui:`
   * teaches is synced apart from it, as `ui_instructions`, whatever is given here.
   */
  instructions?: string;
  /**
   * A guardrail.md: frontmatter saying how a turn is screened, then the policy in prose.
   *
   * It is enforced in the backend, so a turn the policy refuses never reaches the model.
   */
  guardrail?: string;
  /** An agent directory, whose contents fill in whatever is left out here. */
  folder?: Folder;
  /** Which models hold the conversation. */
  pipeline?: Pipeline;
  harness?: Harness;
  /** Labels every request the session makes, so spend can be attributed. */
  costTracking?: Record<string, string>;
  /** Who the memories are about, under `user_id`, and what narrows recall. */
  memoryFilter?: Record<string, string>;
  /**
   * The IANA zone the agent's sessions are in, such as `Europe/Lisbon`, unless a call names
   * its own: `join`, `chat`, `answer`, `reply`, `startCall` and `waitForCall` each take one
   * for the person on that call, since one agent serves callers in many zones. The agent
   * tells the date and the hour in it, so a time a caller gives is theirs. Empty sends none,
   * which leaves the user's stored zone, then the agent config's default, to decide. Nothing
   * is read from the machine the agent runs on, whose zone is not the caller's.
   */
  timezone?: string;
  /** Who the agent joins a call as. Empty is derived from the name. */
  userId?: string;
  /** The caller's own functions. One is created when none is passed. */
  tools?: Tools;
  /** The router this agent talks to. */
  client?: StreamAgents | BackendOptions;
  /** Signs the link a person opens to join a session's call. Built from the environment when needed. */
  edge?: Edge;
}

/** How a session the agent opens is watched, and whose zone it is in. */
export interface CallOptions extends SessionOptions {
  /**
   * The IANA zone of the person on this call, when the app knows it, over the agent's own
   * `timezone`. Empty uses the agent's. A zone the router does not know is refused with a 400
   * `invalid_timezone`, and the session is not opened.
   */
  timezone?: string;
}

/** The options of `startCall`: how it places the call, plus the options of the session it opens. */
export interface StartCallOptions extends CallOptions {
  /**
   * What the agent does when an answering machine answers: `hang_up` or `leave_message`. The
   * vendor reports the machine, or the router decides from the first words when the vendor
   * cannot. A message must have 1 to 1000 characters, not only spaces. `leave_message` does not
   * work with a speech-to-speech agent. `startCall` refuses a blank or too long message, and
   * `leave_message` with `pipeline.sts`, before it places the call.
   */
  voicemail?: Voicemail | undefined;
  /**
   * How long the phone rings before the call stops, in seconds. Empty keeps the default of the
   * vendor, which is long enough to reach voicemail.
   */
  ringTimeout?: number | undefined;
  /** Keys to press after the person answers, for example `"ww1234#"`. */
  initialDigits?: string | undefined;
  /**
   * Custom data for the Stream call, as string pairs. The agent in the call can read it. Do not
   * use the key `phone_number`.
   */
  custom?: Readonly<Record<string, string>> | undefined;
}

/** How the next call to a number is waited for, and then held. */
export interface WaitForCallOptions extends CallOptions {
  /**
   * What attaching the number returned. A call that arrives while this runs is held, and answered
   * once it resolves; when it rejects, so does the wait. A number on your own SIP trunk comes with
   * the `sip_username` and `sip_password` your carrier signs in with. Save them here and set them
   * at the carrier: the password comes only with the attach that first attaches the number, and is
   * a secret, so keep it out of logs.
   */
  onAttached?: (attached: Schemas['AttachedNumber']) => void | Promise<void>;
}

/** How a conversation is held. */
export interface ChatOptions extends CallOptions {
  /**
   * The conversation being answered, which names the channel replies are written into.
   *
   * A worker answering several conversations has to set it. Left empty they all join under
   * the agent's user id, and a message arriving for one reaches whichever started last.
   */
  agentId?: string;
}
