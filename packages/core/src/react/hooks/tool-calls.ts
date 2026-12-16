import { useCallback, useMemo } from 'react';
import { useStateStore } from '@stream-io/state-store/react-bindings';
import type { Session } from '../../session/session.js';
import type { SessionState, ToolCall } from '../../session/state-types.js';

/** One tool call as it was last reported, or undefined before the session said anything of it. */
export function useToolCall(
  session: Session,
  id: string,
): ToolCall | undefined {
  const selector = useCallback(
    (state: SessionState) => [state.toolCalls.get(id)] as const,
    [id],
  );
  return useStateStore(session.state, selector)[0];
}

/**
 * The tool calls one agent turn made, in the order they started, re-rendering as one of them
 * changes: the ones to show under that turn's message.
 */
export function useTurnToolCalls(
  session: Session,
  turnId: string,
): readonly ToolCall[] {
  const selector = useMemo(() => {
    let from: SessionState['toolCalls'] | undefined;
    let calls: readonly ToolCall[] = [];
    return (state: SessionState): readonly ToolCall[] => {
      // Asked on every change of the state, a delta of a reply included: only a change of
      // the calls is worth going through them for.
      if (state.toolCalls !== from) {
        from = state.toolCalls;
        calls = [...from.values()].filter((call) => call.turn_id === turnId);
      }
      return calls;
    };
  }, [turnId]);
  return useStateStore(session.state, selector);
}
