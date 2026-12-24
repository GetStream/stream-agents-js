let pauseCurrent: (() => void) | undefined;

/** Pauses the video that plays, if any, for the one whose `pause` this is; returns what lets go of it. */
export const playAlone = (pause: () => void) => {
  if (pauseCurrent !== pause) pauseCurrent?.();
  pauseCurrent = pause;
  return () => {
    if (pauseCurrent === pause) pauseCurrent = undefined;
  };
};
