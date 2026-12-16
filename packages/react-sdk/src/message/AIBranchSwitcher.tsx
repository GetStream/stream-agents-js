import { IconChevronLeft, IconChevronRight } from '../icons.js';
import { cx } from '../internal/utils.js';
import type { BranchSwitch } from '../session/AgentSessionComponentFactory.js';
import { useAgentTranslation } from '../i18n/index.js';

export type AIBranchSwitcherProps = BranchSwitch & {
  readonly className?: string | undefined;
};

/**
 * ‹ i/n ›: which version of a message shows, with arrows to the previous and the next one, each
 * disabled at its end. Renders nothing while there is one version.
 */
export const AIBranchSwitcher = ({
  className,
  count,
  index,
  onNext,
  onPrevious,
}: AIBranchSwitcherProps) => {
  const { t } = useAgentTranslation();
  if (!(count > 1)) {
    return null;
  }
  return (
    <div
      aria-label={t(
        'message.branchSwitcher.versionOf.accessibilityLabel',
        'Version {{ index }} of {{ total }}',
        { index, total: count },
      )}
      className={cx('str-agents__branch-switcher', className)}
      role="group"
    >
      <button
        aria-label={t(
          'message.branchSwitcher.previous.accessibilityLabel',
          'Previous version',
        )}
        className="str-agents__branch-switcher__button"
        disabled={!onPrevious || index <= 1}
        onClick={onPrevious}
        title={t(
          'message.branchSwitcher.previous.accessibilityLabel',
          'Previous version',
        )}
        type="button"
      >
        <IconChevronLeft />
      </button>
      <span aria-hidden className="str-agents__branch-switcher__position">
        {index}/{count}
      </span>
      <button
        aria-label={t(
          'message.branchSwitcher.next.accessibilityLabel',
          'Next version',
        )}
        className="str-agents__branch-switcher__button"
        disabled={!onNext || index >= count}
        onClick={onNext}
        title={t(
          'message.branchSwitcher.next.accessibilityLabel',
          'Next version',
        )}
        type="button"
      >
        <IconChevronRight />
      </button>
    </div>
  );
};
