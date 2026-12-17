import {
  type ChatOption,
  chatOptionWords,
} from '@stream-io/stream-agents/react';

import { IconXmarkSmall } from '../../icons.js';
import { cx } from '../../internal/utils.js';
import { useAgentTranslation } from '../../i18n/index.js';

export type SelectedChatOptionChipProps = {
  readonly option: ChatOption;
  readonly onRemove: () => void;
  /** Whether its remove button can't be pressed, such as while the composer is disabled. */
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
};

/** The way to ask the person picked, with a button that takes it back. */
export const SelectedChatOptionChip = ({
  className,
  disabled = false,
  onRemove,
  option,
}: SelectedChatOptionChipProps) => {
  const { t } = useAgentTranslation();
  const shown = chatOptionWords(option, t);
  const title = shown.shortTitle ?? shown.title;
  return (
    <span className={cx('str-agents__chat-options__chip', className)}>
      {option.icon && (
        <span className="str-agents__chat-options__chip-icon">
          {option.icon}
        </span>
      )}
      <span className="str-agents__chat-options__chip-title">{title}</span>
      <button
        aria-label={t(
          'composer.chatOptions.remove.accessibilityLabel',
          'Remove {{ title }}',
          { title },
        )}
        className="str-agents__chat-options__chip-remove"
        disabled={disabled}
        onClick={onRemove}
        type="button"
      >
        <IconXmarkSmall />
      </button>
    </span>
  );
};
