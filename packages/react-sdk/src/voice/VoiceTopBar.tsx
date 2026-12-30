import { useCallTime } from '@stream-io/stream-agents/react';

import { useAgentTranslation } from '../i18n/index.js';

export type VoiceTopBarProps = {
  /** Who the person talks to: `VoiceView`'s `title`. */
  readonly title: string;
  /** Whether the call is being joined. */
  readonly isConnecting: boolean;
  /** When it was joined, in milliseconds since the epoch: undefined while it is not. */
  readonly joinedAt: number | undefined;
};

/** Over the call: who the person talks to, and how long the call has lasted. */
export const VoiceTopBar = ({
  isConnecting,
  joinedAt,
  title,
}: VoiceTopBarProps) => {
  const { t } = useAgentTranslation();
  return (
    <header className="str-agents__voice__top-bar">
      <h2 className="str-agents__voice__title">{title}</h2>
      <p className="str-agents__voice__status">
        {joinedAt !== undefined ? (
          <Duration joinedAt={joinedAt} />
        ) : (
          isConnecting && t('voice.call.connecting.label', 'Connecting...')
        )}
      </p>
    </header>
  );
};

/** On its own, so only this is rendered each second. */
const Duration = ({ joinedAt }: { readonly joinedAt: number }) => {
  const { t } = useAgentTranslation();
  const duration = useCallTime(joinedAt);
  return t('voice.call.duration.label', 'Voice chat · {{ duration }}', {
    duration,
  });
};
