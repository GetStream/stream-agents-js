import type { VoiceCallRecord } from '@stream-io/stream-agents/chat';
import { callTimeOf } from '@stream-io/stream-agents/react';

import { useAgentTranslation } from '../i18n/index.js';
import {
  IconCallFailed,
  IconPhoneDownSmall,
  IconWaveformSmall,
} from '../icons.js';

export type VoiceCallStatusViewProps = {
  /** The call, once it is over: one of `state.voiceCalls`. */
  readonly call: VoiceCallRecord;
};

/** The line a voice call leaves in the conversation: how long it lasted, or that it came to nothing. */
export const VoiceCallStatusView = ({
  call: { durationMs, outcome },
}: VoiceCallStatusViewProps) => {
  const { t } = useAgentTranslation();
  const { icon, text } = (() => {
    switch (outcome) {
      case 'failed':
        return {
          icon: <IconCallFailed />,
          text: t('voice.call.failed.label', 'Voice chat failed'),
        };
      case 'cancelled':
        return {
          icon: <IconPhoneDownSmall />,
          text: t('voice.call.cancelled.label', 'Voice chat cancelled'),
        };
      default:
        return {
          icon: <IconWaveformSmall />,
          text: t('voice.call.duration.label', 'Voice chat · {{ duration }}', {
            duration: callTimeOf(durationMs ?? 0),
          }),
        };
    }
  })();
  return (
    <div className="str-agents__voice-call-status" data-outcome={outcome}>
      {icon}
      <span>{text}</span>
    </div>
  );
};
