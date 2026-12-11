import { AudioLevel } from '@stream-io/stream-agents/react';
import { useCallback, useEffect, useRef } from 'react';

/**
 * The live level of the microphone, from 0 to 1, while `active`: a stable getter that measures it
 * when called, so a view reading it once a frame re-renders nothing. It returns `null` while the
 * microphone isn't open, or where the browser can't open it or has no Web Audio.
 *
 * Opens a microphone stream of its own, apart from any the browser's speech recognition holds,
 * and lets go of it once no longer active and on unmount.
 */
export const useMicrophoneLevel = (active: boolean) => {
  const level = useRef<AudioLevel | null>(null);

  useEffect(() => {
    const devices =
      typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
    if (!active || typeof devices?.getUserMedia !== 'function') {
      return;
    }
    let stopped = false;
    let stream: MediaStream | undefined;
    devices
      .getUserMedia({ audio: true })
      .then((opened) => {
        if (stopped) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        level.current = new AudioLevel(opened);
      })
      // Without the microphone the bars stay silent: dictation itself reports a refusal.
      .catch(() => undefined);
    return () => {
      stopped = true;
      level.current?.stop();
      level.current = null;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [active]);

  return useCallback((): number | null => level.current?.read() ?? null, []);
};
