import { useSyncExternalStore } from 'react';

const COARSE_POINTER = '(pointer: coarse)';

const subscribeToPointer = (onChange: () => void) => {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => undefined;
  }
  const query = window.matchMedia(COARSE_POINTER);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the main pointer is a finger, as on a phone, whose browser can take a photo. */
export const useCoarsePointer = () =>
  useSyncExternalStore(
    subscribeToPointer,
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(COARSE_POINTER).matches,
    () => false,
  );
