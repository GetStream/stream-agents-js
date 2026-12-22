import type { AgentHistoryItem } from '@stream-io/stream-agents';

import { useAgentTranslation } from '../i18n/index.js';

export type HistoryRowProps = {
  readonly item: AgentHistoryItem;
  /** Whether it is the conversation on screen. */
  readonly isSelected: boolean;
  /** Whether Tab stops at it: at one row of the list. */
  readonly isTabStop: boolean;
  readonly onOpen: (item: AgentHistoryItem) => void;
};

/** One conversation of the history: its title, which opens it. */
export const HistoryRow = ({
  isSelected,
  isTabStop,
  item,
  onOpen,
}: HistoryRowProps) => {
  const { t } = useAgentTranslation();
  return (
    <li className="str-agents__history__row">
      <button
        aria-current={isSelected ? 'page' : undefined}
        className="str-agents__history__open"
        data-id={item.id}
        // A title in another direction than the app's is cut off at its own end.
        dir="auto"
        onClick={() => onOpen(item)}
        tabIndex={isTabStop ? 0 : -1}
        type="button"
      >
        {item.title ?? t('history.untitled.label', 'New conversation')}
      </button>
    </li>
  );
};
