import { useEffect, useRef } from 'react';
import type { Session } from '../../session/session.js';
import type { SessionEvent } from '../../session/types.js';

/**
 * Calls `handler` with every event of `kind` while the component is mounted. The latest
 * `handler` is the one called, so it need not be memoised.
 */
export function useSessionEvent(
  session: Session,
  kind: string,
  handler: (event: SessionEvent) => void,
): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(
    () => session.on(kind, (event) => latest.current(event)),
    [session, kind],
  );
}
