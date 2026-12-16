import type { Turn } from '../../session/conversation.js';
import { useStateStore } from '@stream-io/state-store/react-bindings';
import type { Session } from '../../session/session.js';
import type { SessionState } from '../../session/state-types.js';

const EMPTY_TURNS: readonly Turn[] = Object.freeze([]);

const turnsOf = ({ turns }: SessionState) => ({ turns });

/**
 * The live conversation transcript — both the caller's speech as it arrives (`interim: true`,
 * then settled) and the agent's streaming replies — in chronological order.
 */
export function useTranscript(session: Session | undefined): readonly Turn[] {
  return useStateStore(session?.state, turnsOf)?.turns ?? EMPTY_TURNS;
}
