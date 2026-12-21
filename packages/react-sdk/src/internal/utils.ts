import { useSyncExternalStore } from 'react';

/** The class names that are set, joined: the package's own `clsx`. */
export const cx = (
  ...names: readonly (string | false | null | undefined)[]
): string => names.filter(Boolean).join(' ');

/** Whether an element is laid out right to left, where the arrow keys go the other way. */
export const isRtl = (element: Element): boolean =>
  getComputedStyle(element).direction === 'rtl';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** Whether the person asked for less motion, read once. */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(REDUCED_MOTION).matches;

const subscribeToReducedMotion = (onChange: () => void) => {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => undefined;
  }
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the person asked for less motion, following their setting as it changes. */
export const useReducedMotion = (): boolean =>
  useSyncExternalStore(
    subscribeToReducedMotion,
    prefersReducedMotion,
    () => false,
  );
