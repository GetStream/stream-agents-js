import type { OpenAgentSession } from '../../chat/agent-chat/types.js';
import type { AgentTransportRequest } from '../../chat/transport/types.js';
import type { AIMessage } from '../types.js';

/** @internal Where a live `AgentSessionState` gets its session from, and how it lets go of it. */
export interface LiveSource {
  /** Opens the session: carries `sessionId` on, or opens a new one without. */
  readonly open: OpenAgentSession;
  /** The conversation carried on, or undefined for a new one. */
  readonly sessionId: string | undefined;
  /** Whether `close()` ends a session started here, or the one handed over, rather than detaching it. */
  readonly closeOnDispose: boolean;
  /**
   * Whether a session `open` makes without an id is one it created here, a new conversation that
   * may be deleted when it can't be used, rather than one the app's function attached to.
   */
  readonly createsSession?: boolean;
  /**
   * Whether `open` hands back the same session each time, as `fromSession`'s does: it is let go
   * of only on `close()`, never because its channel could not be read, which opening it again
   * would then hand back detached.
   */
  readonly keepsSession?: boolean;
}

/** A question as the transport takes it: its photos as attachments, the effort as the composer's option. */
export type Request = AgentTransportRequest<AIMessage>;
