import type {
  AgentSessionStateValue,
  AIToolCall,
  SessionConnectionState,
  ThinkingStatus,
} from '../types.js';

/** What the person reads while the device has no network. */
export const OFFLINE_MESSAGE =
  "You're offline. Check your internet connection and try again.";

/** What the person reads when the agent could not write its reply, or did not start it in time. */
export const COULD_NOT_ANSWER = "The agent couldn't answer.";

/** What a skill working on the answer says when the router names none. */
export const CHECKING_SOURCES = 'Checking sources…';

/** How long a switch to another version may take before it shows as failed: the kit's own. */
export const SWITCH_TIMEOUT_MS = 30_000;

/** How long the agent may take to start its reply unless `replyTimeoutMs` says otherwise. */
export const REPLY_TIMEOUT_MS = 5 * 60_000;

export const IDLE: ThinkingStatus = Object.freeze({ kind: 'idle' });

export const STREAMING: ThinkingStatus = Object.freeze({ kind: 'streaming' });

export const CONNECTING: SessionConnectionState = Object.freeze({
  kind: 'connecting',
});

export const READY: SessionConnectionState = Object.freeze({ kind: 'ready' });

export const NO_CALLS: readonly AIToolCall[] = Object.freeze([]);

/** What a live conversation shows before its session is opened: nothing yet. */
export const EMPTY: AgentSessionStateValue = Object.freeze({
  connection: Object.freeze({ kind: 'idle' }),
  messages: Object.freeze([]),
  hasMessages: false,
  status: IDLE,
  hasOlderMessages: false,
  isOffline: false,
  activeToolCalls: NO_CALLS,
  session: undefined,
  isSwitchingBranch: false,
  ratings: Object.freeze({}),
});
