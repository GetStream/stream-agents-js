import { useMemo, useSyncExternalStore } from 'react';
import type { AgentHandle } from '../../resources/handle.js';

/** A new owner for a different client or sign-in, even for a batched A → B → A.
 * Replacing the token or profile of the same user keeps the conversation. */
export function useAgentOwner(agent: AgentHandle | undefined): object {
  const store = agent?.clientState;
  const { subscribe, snapshot } = useMemo(() => {
    let owner = { id: store?.getLatestValue().user?.id };
    return {
      snapshot: () => owner,
      subscribe: (notify: () => void) =>
        store?.subscribe(({ user }) => {
          if (owner.id !== user?.id) {
            owner = { id: user?.id };
            notify();
          }
        }) ?? (() => {}),
    };
  }, [store]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
