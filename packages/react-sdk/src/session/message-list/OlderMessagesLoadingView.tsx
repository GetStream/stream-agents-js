import { useAgentTranslation } from '../../i18n/index.js';
import { IconLoading } from '../../icons.js';

/** The spinner above the messages while older ones load: the default `OlderMessagesLoadingView`. */
export const OlderMessagesLoadingView = () => {
  const { t } = useAgentTranslation();
  return (
    <div
      aria-label={t(
        'session.messageList.loadingOlder.accessibilityLabel',
        'Loading older messages',
      )}
      className="str-agents__message-list__loading-older"
      role="progressbar"
    >
      <IconLoading />
    </div>
  );
};
