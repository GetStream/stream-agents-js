import type { AgentHistoryItem } from '@stream-io/stream-agents';
import { useId } from 'react';

import { IconMore } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';
import { RenameField, type RenameFieldProps } from './RenameField.js';
import { useLongPress } from './useLongPress.js';

export type HistoryRowProps = {
  readonly item: AgentHistoryItem;
  /** Whether it is the conversation on screen. */
  readonly isSelected: boolean;
  /** Whether Tab stops at it: at one row of the list. */
  readonly isTabStop: boolean;
  readonly isMenuOpen: boolean;
  readonly isRenaming: boolean;
  readonly onOpen: (item: AgentHistoryItem) => void;
  /** Opens its menu, or closes it. */
  readonly onMenu: (item: AgentHistoryItem) => void;
  readonly onRenamed: RenameFieldProps['onDone'];
};

/**
 * One conversation of the history: its title, which opens it, and a button for its menu, which a
 * long press on the title opens too. The title is a field while it is being renamed.
 */
export const HistoryRow = ({
  isMenuOpen,
  isRenaming,
  isSelected,
  isTabStop,
  item,
  onMenu,
  onOpen,
  onRenamed,
}: HistoryRowProps) => {
  const { t } = useAgentTranslation();
  const id = useId();
  const longPress = useLongPress(() => onMenu(item));
  if (isRenaming) {
    return (
      <li className="str-agents__history__row">
        <RenameField item={item} onDone={onRenamed} />
      </li>
    );
  }
  const moreLabel = t('history.row.more.label', 'More options');
  return (
    <li className="str-agents__history__row">
      <button
        aria-current={isSelected ? 'page' : undefined}
        className="str-agents__history__open"
        data-id={item.id}
        // A title in another direction than the app's is cut off at its own end.
        dir="auto"
        id={`${id}title`}
        onClick={() => {
          // With its menu open, this is the finger of a long press lifting: any other press has
          // closed the menu by now.
          if (!isMenuOpen) {
            onOpen(item);
          }
        }}
        onTouchEnd={(event) => {
          // Nor is it a press that takes focus from the menu.
          if (isMenuOpen && event.cancelable) {
            event.preventDefault();
          }
        }}
        tabIndex={isTabStop ? 0 : -1}
        type="button"
        {...longPress}
      >
        {item.title ?? t('history.untitled.label', 'New conversation')}
      </button>
      <button
        aria-expanded={isMenuOpen}
        aria-haspopup="menu"
        aria-label={moreLabel}
        // Which conversation's they are: by its own label, then the title.
        aria-labelledby={`${id}more ${id}title`}
        className="str-agents__history__more"
        data-id={item.id}
        id={`${id}more`}
        onClick={() => onMenu(item)}
        // Reached from the title with the arrow keys: the list is one stop for Tab.
        tabIndex={-1}
        title={moreLabel}
        type="button"
      >
        <IconMore />
      </button>
    </li>
  );
};
