import { IconXmark } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';

// Something the composer has to say, above it, until it is dismissed.
export const ComposerNotice = ({
  onDismiss,
  text,
}: {
  readonly onDismiss?: (() => void) | undefined;
  readonly text: string;
}) => {
  const { t } = useAgentTranslation();
  return (
    <div className="str-agents__message-composer__notice" role="alert">
      <span>{text}</span>
      {onDismiss && (
        <button
          aria-label={t('common.dismiss.label', 'Dismiss')}
          className="str-agents__message-composer__notice-dismiss"
          onClick={onDismiss}
          title={t('common.dismiss.label', 'Dismiss')}
          type="button"
        >
          <IconXmark />
        </button>
      )}
    </div>
  );
};
