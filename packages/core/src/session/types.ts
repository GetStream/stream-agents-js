import type { Schemas } from '../client/client.js';
import type { ReconnectOptions } from '../socket/reconnect.js';
import type { Frame } from '../socket/socket.js';
import type { ChatClient } from '../stream/types.js';
import type { ToolApproval } from '../tools/types.js';
import type { Tools } from '../tools/tools.js';

/** A call of one of the caller's functions, waiting for the person to allow it. */
export interface ToolApprovalRequest {
  /** The call's id, which `decide` answers it by. */
  readonly id: string;
  /** The function the model wants run. */
  readonly name: string;
  /** The arguments as the model wrote them, a JSON object encoded as a string. */
  readonly arguments: string;
  /** The question the function asks. */
  readonly approval: ToolApproval;
  /**
   * The model's own words for why it wants the call, from the argument the approval names,
   * or the empty string.
   */
  readonly reason: string;
}

/** A person's answer to a call that asks first, for `Session.decide`. */
export interface ToolDecision {
  readonly allowed: boolean;
  /** What a declined call's step shows. */
  readonly summary?: string;
  /**
   * The call as the conversation shows it, for one this session was not asked on its own
   * socket: its function, its arguments as JSON, and the request and turn it is part of.
   */
  readonly call?: {
    readonly name: string;
    readonly arguments?: string;
    readonly requestId?: string;
    readonly turnId?: string;
    /** The person the step waits for, when it names one. Another person's call is left alone. */
    readonly targetUserId?: string;
  };
}

/** Somebody on the call, as the backend reports them. */
export interface Participant {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
}

/**
 * One thing the conversation did.
 *
 * `kind` is the backend's own name for it: joined, hearing, heard, decision, responding,
 * response_delta, reasoning_delta, responded, said, blocked, speaking, spoke, turn, delegated,
 * task_settled, task_cancelled, tool_started, tool_updated, tool_ran, tool_held,
 * tool_call.started, tool_call.progress and tool_call.finished (each call's state, also kept in
 * `session.state`), tool_result_ignored, tool_approval_ignored, transferred, pressed,
 * looked_up, backchannel, interrupted, overlap_decided, conversation_compacted,
 * conversation_updated, models_changed, connector_unavailable, connector_scope_required,
 * consent_confirmed (how a sign-in that was confirmed ended), command_stopped, error and left, and
 * tool_call for a call waiting in the state's `approvals`. An event is told after `session.state`
 * holds what its frame changed. The fields below are filled from whichever of those carry them,
 * and `frame` is the whole thing for anything they do not cover.
 *
 * `speaking` is an utterance starting to be heard, and `text` is what the voice had been sent
 * for it by then; its `frame` has `turn_id`, `synthesis_id` and `at`. The utterance's `spoke`
 * follows with the same `synthesis_id`, its `characters` and `audio_duration_ms`, which is
 * how a page reveals a reply as it is said rather than as it is written. `session.speech`
 * does that sum, by turn, without a loop of its own.
 */
export interface SessionEvent {
  readonly kind: string;
  readonly text: string;
  readonly participant?: Participant;
  readonly interrupted: boolean;
  readonly pendingWork: boolean;
  readonly error: string;
  /**
   * On `responded`, why the model stopped before it finished the reply, such as
   * `max_output_tokens`, `content_filter` or `schema_failed`. Absent when the reply is whole.
   * More may come, so a `switch` over it needs a `default`.
   */
  readonly incompleteReason?: string;
  readonly frame: Frame;
}

export interface SessionOptions {
  /** The caller's own functions, which the model is offered and this process runs. */
  tools?: Tools;
  /** Also report what the caller is part way through saying, as `hearing` events. */
  interim?: boolean;
  /** Report the router's own routing decisions. On by default at the backend. */
  decisions?: boolean;
  /**
   * Whether to watch the conversation. On by default.
   *
   * A watched conversation is the lower-latency arrangement and the only one that reports
   * what the agent is doing word by word. A page on a hosted deployment can watch one too:
   * the socket carries the credential in its query, where the proxy reads it. Off, the
   * conversation is opened and read over HTTP instead — `responses.create()` asks,
   * `responses.items` reads the turn back — and `say`, `interrupt` and `events` have
   * nothing to send to.
   */
  watch?: boolean;
  /**
   * How the socket is dialled again when it drops, as it does when the network blinks or the
   * router is redeployed, or `false` to end the session with it. On by default.
   *
   * While it is away, the `connection` of `session.state` says so, and `events()`, the state and
   * the calls waiting for approval carry on. Once it is back the router sends what was missed. A
   * session whose socket could not come back within `giveUpAfterMs` ends, and is carried on with
   * `sessions.attach(id)`, which `AgentChat` does by itself.
   */
  reconnect?: false | ReconnectOptions;
}

/**
 * How to carry a conversation on. The tools given are declared to the router in place of the
 * ones it was opened with, as on a fork.
 */
export interface AttachOptions extends SessionOptions {
  /**
   * How long the model waits for one of your tools, in milliseconds, in place of what the
   * conversation ran with. Left out, it keeps that, also after it ended. Zero is 30 seconds.
   */
  tool_timeout_ms?: number;
  /**
   * Whether to open the session's socket before returning it. True by default. False returns it
   * as soon as the router has read it, and `session.start()` opens the socket: a page can read
   * the conversation's channel meanwhile, rather than wait the few seconds the router takes to
   * carry on one that ended. Ignored with `watch: false`.
   */
  start?: boolean;
}

/** @deprecated `AttachOptions`, which both `sessions.attach` and `sessions.resume` take. */
export type ResumeOptions = AttachOptions;

/** What to change about a conversation while continuing it. */
export interface ForkOptions
  extends
    Omit<Schemas['ForkSessionRequest'], 'model_overwrites'>,
    SessionOptions {
  /**
   * What to change about the models, over whatever the parent was running. Server side only: a
   * device sending it is refused with a 403.
   */
  modelOverwrites?: Schemas['ModelOverwrites'];
}

/**
 * Stream Chat, as this session's transcript.
 *
 * The channel is this package's own `ChatChannel`, or a stream-chat 9 or 10 `Channel` when the app
 * handed its `StreamChat` over with `client.use({ chat })`. Typed loosely for that reason: a
 * caller names the one it has, `(await session.chat()).channel as ChatChannel`.
 */
export interface SessionChat {
  /** The connected chat client: this package's own, or the app's `StreamChat`. */
  client: ChatClient;
  /** The channel replies are written into. */
  channel: unknown;
}
