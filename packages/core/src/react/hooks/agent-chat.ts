import type { AgentChat } from '../../chat/agent-chat/agent-chat.js';
import type { AgentChatMessage } from '../../chat/agent-chat/types.js';
import { useStateStore } from '@stream-io/state-store/react-bindings';
import type { Session } from '../../session/session.js';
import type { SessionState } from '../../session/state-types.js';

/** What a selector picks: an object or an array of values, each compared by identity. */
type Selection = Readonly<Record<string, unknown>> | readonly unknown[];

/**
 * What `selector` picks of the state of the session a written conversation is held in,
 * re-rendering only when that changed, or undefined while it has none. It moves to the next
 * session when the conversation does, as after a drop the first did not come back from: for a
 * connection banner beside the AI components.
 *
 * ```tsx
 * const connected = ({ connection }: SessionState) => ({ connection });
 * const shown = useAgentChatSessionState(chat, connected);
 * ```
 */
export function useAgentChatSessionState<
  M extends AgentChatMessage,
  O extends Selection,
>(chat: AgentChat<M>, selector: (state: SessionState) => O): O | undefined {
  const { session } = useStateStore(chat.state, heldIn);
  return useStateStore(session?.state, selector);
}

/** The session a written conversation is held in. */
const heldIn = ({ session }: { session: Session | undefined }) => ({ session });
