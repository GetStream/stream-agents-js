import type { VoiceState } from '@stream-io/stream-agents/voice';
import { useEffect } from 'react';

import { type SharedValue, useSharedValue } from 'react-native-reanimated';

/** How often the level of whoever talks is read into the visual: as often as it changes on a call. */
const LEVEL_INTERVAL_MS = 33;

/** The level of whoever talks on `voice`'s call, for the visual, while the call is up. */
export const useVoiceAudioLevel = (
  voice: VoiceState,
  isActive: boolean,
): SharedValue<number | null> => {
  const level = useSharedValue<number | null>(null);
  useEffect(() => {
    if (!isActive) {
      level.value = null;
      return;
    }
    const timer = setInterval(() => {
      level.value = voice.audioLevel() ?? null;
    }, LEVEL_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      level.value = null;
    };
  }, [isActive, level, voice]);
  return level;
};
