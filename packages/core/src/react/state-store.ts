import { StateStore } from '@stream-io/state-store';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

type State = Record<string, unknown>;
type Selection = Readonly<Record<string, unknown> | readonly unknown[]>;

const noop = () => {};

/**
 * Subscribes a component to a `StateStore`, on React's own `useSyncExternalStore`.
 *
 * - With a `selector`, the component renders again only when the selection changes (a shallow
 *   comparison, as `StateStore.doSelectionsEqual` makes it) and the hook answers the selection.
 *   Declare the selector outside the component or memoise it: a new one subscribes again.
 * - Without one, it renders again on every change and answers the whole state.
 *
 * Answers `undefined` while `store` is `undefined`.
 */
export function useStateStore<T extends State>(store: StateStore<T>): T;
export function useStateStore<T extends State>(
  store: StateStore<T> | undefined,
): T | undefined;
export function useStateStore<T extends State, O extends Selection>(
  store: StateStore<T>,
  selector: (value: T) => O,
): O;
export function useStateStore<T extends State, O extends Selection>(
  store: StateStore<T> | undefined,
  selector: (value: T) => O,
): O | undefined;
export function useStateStore<T extends State, O extends Selection>(
  store: StateStore<T> | undefined,
  selector?: (value: T) => O,
): T | O | undefined {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!store) {
        return noop;
      }
      return selector
        ? store.subscribeWithSelector(selector, onStoreChange)
        : store.subscribe(onStoreChange);
    },
    [store, selector],
  );
  // The selection is kept while the state it was made from is, and while a new one equals it,
  // so React sees the same snapshot and doesn't render again.
  const getSnapshot = useMemo(() => {
    let cached: [state: T, selection: O] | undefined;
    return () => {
      const state = store?.getLatestValue();
      if (!state || !selector) {
        return state;
      }
      if (cached && Object.is(cached[0], state)) {
        return cached[1];
      }
      const selected = selector(state);
      const selection =
        cached && StateStore.doSelectionsEqual(cached[1], selected)
          ? cached[1]
          : selected;
      cached = [state, selection];
      return selection;
    };
  }, [store, selector]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
