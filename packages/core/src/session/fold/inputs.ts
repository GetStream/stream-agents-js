import type { Schemas } from '../../client/client.js';
import type { ConnectionState } from '../../socket/reconnect.js';
import type { ToolApprovalRequest } from '../types.js';
import type { Frame } from '../../socket/socket.js';
import type { SpeechSnapshot } from '../../voice/speech/types.js';

/**
 * Something that moves a session's state: a frame off its socket, or one of the few things that
 * happen on this side of it.
 *
 * - `frame`: one frame, as the socket read it.
 * - `said`: what the caller typed, shown before the router has confirmed hearing it, under an
 *   id of the caller's choosing; `unsaid` takes it back out, for a question that could not be asked.
 * - `connection`: where the socket is now. `disconnected` is the end: nothing is in flight after it.
 * - `resumed`: the socket came back. Not `complete`, some of what happened while it was away
 *   is gone, so what was in flight is no longer waited for.
 * - `session`: the session as the router last described it, which also says whether the agent
 *   is on its call.
 * - `approvals`: the calls waiting for the person, as the session now holds them.
 * - `speech`: where the agent's voice is, as the speech clock has it.
 */
export type SessionInput =
  | { readonly type: 'frame'; readonly frame: Frame }
  | { readonly type: 'said'; readonly id: string; readonly text: string }
  | { readonly type: 'unsaid'; readonly id: string }
  | { readonly type: 'connection'; readonly connection: ConnectionState }
  | { readonly type: 'resumed'; readonly complete: boolean }
  | {
      readonly type: 'session';
      readonly session: Schemas['Session'];
      /** Asked before the socket last said whether the agent is on the call, which then stands. */
      readonly keepOnCall?: boolean;
    }
  | {
      readonly type: 'approvals';
      readonly approvals: readonly ToolApprovalRequest[];
    }
  | {
      readonly type: 'speech';
      readonly speech: SpeechSnapshot | undefined;
      readonly awaiting: boolean;
    };

/** How a fold starts, and where it gets what a frame does not carry. */
export interface SessionFoldOptions {
  /** The session as it was opened. */
  session: Schemas['Session'];
  /** Where its socket is to begin with. */
  connection: ConnectionState;
  /** Names a participant's turn the router gave no id. Random by default. */
  newId?: () => string;
}
