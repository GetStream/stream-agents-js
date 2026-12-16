import {
  type VoiceAgentState,
  voiceStateLabel,
} from '@stream-io/stream-agents/react';

import { useAgentTranslation } from '../i18n/index.js';

/** The accessible name of a voice visualization: "Voice agent" and what it is doing. */
export const useVoiceStateLabel = (state: VoiceAgentState) => {
  const { t } = useAgentTranslation();
  return t('voice.agent.accessibilityLabel', 'Voice agent: {{ state }}', {
    state: voiceStateLabel(state, t),
  });
};
