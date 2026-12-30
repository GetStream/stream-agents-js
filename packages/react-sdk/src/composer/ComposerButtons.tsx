import {
  IconMicrophone,
  IconPlus,
  IconSend,
  IconStopFill,
  IconWaveform,
  IconXmark,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import type {
  ComposerInputTrailingParams,
  LeadingComposerParams,
} from './composer-factory/types.js';

/** The button before the text: a plus that opens the picker. */
export const AddAttachmentsButton = ({
  disabled,
  expanded,
  onTap,
  opensMenu,
}: LeadingComposerParams) => {
  const { t } = useAgentTranslation();
  const closes = opensMenu && expanded;
  const label = closes
    ? t('common.close.label', 'Close')
    : t('composer.addAttachments.accessibilityLabel', 'Add files');
  return (
    <button
      aria-expanded={opensMenu ? expanded : undefined}
      aria-haspopup={opensMenu ? 'menu' : undefined}
      aria-label={label}
      className={cx(
        'str-agents__message-composer__round-button',
        'str-agents__message-composer__add',
        closes && 'str-agents__message-composer__add--close',
      )}
      disabled={disabled}
      onClick={onTap}
      // The plus shows its own tooltip, the browser's would show over it.
      title={closes ? label : undefined}
      type="button"
    >
      {closes ? <IconXmark /> : <IconPlus />}
      {!closes && (
        <span aria-hidden className="str-agents__message-composer__tooltip">
          {label}
        </span>
      )}
    </button>
  );
};

export type ComposerPrimaryButtonProps = {
  /** Whether the agent is answering: the button then stops it. */
  readonly isAnswering: boolean;
  /** Whether there is something to send. */
  readonly canSend: boolean;
  readonly onStop: () => void;
  /** Starts voice mode, offered while there is nothing to send. */
  readonly onStartVoice?: (() => void) | undefined;
  /** Whether voice mode can't be started now, such as while a call is up. False by default. */
  readonly isVoiceDisabled?: boolean | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * The composer's main button: stop while the agent answers, send while there is something to
 * send, and otherwise voice mode where it is offered, else a send button that can't be pressed.
 * Send submits the form around it.
 */
export const ComposerPrimaryButton = ({
  canSend,
  disabled = false,
  isAnswering: answering,
  isVoiceDisabled = false,
  onStartVoice,
  onStop,
}: ComposerPrimaryButtonProps) => {
  const { t } = useAgentTranslation();
  const className = cx(
    'str-agents__message-composer__round-button',
    'str-agents__message-composer__primary',
  );
  if (answering) {
    return (
      <button
        aria-label={t('composer.stop.accessibilityLabel', 'Stop')}
        className={cx(className, 'str-agents__message-composer__primary--stop')}
        onClick={onStop}
        title={t('composer.stop.accessibilityLabel', 'Stop')}
        type="button"
      >
        <IconStopFill />
      </button>
    );
  }
  if (!canSend && onStartVoice && !disabled) {
    return (
      <button
        aria-label={t(
          'composer.startVoice.accessibilityLabel',
          'Start voice mode',
        )}
        className={cx(
          className,
          'str-agents__message-composer__primary--voice',
        )}
        disabled={isVoiceDisabled}
        onClick={onStartVoice}
        title={t('composer.startVoice.accessibilityLabel', 'Start voice mode')}
        type="button"
      >
        <IconWaveform />
      </button>
    );
  }
  return (
    <button
      aria-label={t('composer.send.accessibilityLabel', 'Send')}
      className={cx(
        className,
        'str-agents__message-composer__send',
        canSend && 'str-agents__message-composer__round-button--active',
      )}
      disabled={!canSend}
      title={t('composer.send.accessibilityLabel', 'Send')}
      type="submit"
    >
      <IconSend />
    </button>
  );
};

/** The dictation button, where the browser can listen: it turns the composer to dictation. */
export const ComposerDictationButton = ({
  disabled,
  onStartDictation,
}: ComposerInputTrailingParams) => {
  const { t } = useAgentTranslation();
  if (!onStartDictation) {
    return null;
  }
  return (
    <button
      aria-label={t(
        'composer.dictation.start.accessibilityLabel',
        'Start dictation',
      )}
      className="str-agents__message-composer__round-button"
      disabled={disabled}
      onClick={onStartDictation}
      title={t(
        'composer.dictation.start.accessibilityLabel',
        'Start dictation',
      )}
      type="button"
    >
      <IconMicrophone />
    </button>
  );
};
