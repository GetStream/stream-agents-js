import { useAgentTranslation } from '../../i18n/index.js';
import { IconArrowDown } from '../../icons.js';
import type { ScrollToLatestButtonParams } from '../component-factory/types.js';

/** The round button back to the latest message: the default `ScrollToLatestButton`. */
export const ScrollToLatestButton = ({
  scrollToLatest,
}: ScrollToLatestButtonParams) => {
  const { t } = useAgentTranslation();
  const label = t(
    'session.messageList.scrollToLatest.accessibilityLabel',
    'Scroll to bottom',
  );
  return (
    <button
      aria-label={label}
      className="str-agents__message-list__scroll-to-latest"
      onClick={scrollToLatest}
      title={label}
      type="button"
    >
      <IconArrowDown />
    </button>
  );
};
