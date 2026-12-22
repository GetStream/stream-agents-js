import { useStableCallback } from '@stream-io/stream-agents/react';
import { useEffect, useId, useRef } from 'react';

const ENTRY = 'str-agents__overlay';

const entryOf = (state: unknown) =>
  typeof state === 'object' && state !== null
    ? (state as { [ENTRY]?: unknown })[ENTRY]
    : undefined;

/**
 * Calls `onBack` on the browser's back gesture or button, rather than letting it leave the page:
 * what is open over the page has a history entry of its own meanwhile, at the same address and
 * with what the app's router keeps in its state. Closed another way, it takes the entry back.
 */
export const useBackGesture = (enabled: boolean, onBack: () => void) => {
  const id = useId();
  const back = useStableCallback(onBack);
  // Waits a moment, so an effect run again at once, as in strict mode, keeps its entry.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    if (leaving.current === undefined) {
      const state: unknown = history.state;
      history.pushState(
        { ...(typeof state === 'object' ? state : undefined), [ENTRY]: id },
        '',
      );
    } else {
      clearTimeout(leaving.current);
      leaving.current = undefined;
    }
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
      leaving.current = setTimeout(() => {
        leaving.current = undefined;
        // Not once the gesture took it, or the app went on to another page from it.
        if (entryOf(history.state) === id) {
          history.back();
        }
      });
    };
  }, [back, enabled, id]);
};
