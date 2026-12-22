import type { AgentHistoryItem } from '@stream-io/stream-agents';
import {
  historyGroups,
  type HistoryGroupKey,
} from '@stream-io/stream-agents/react';
import { useId } from 'react';

import { useAgentTranslation } from '../i18n/index.js';
import { HistoryRow, type HistoryRowProps } from './HistoryRow.js';

export type HistoryGroupsProps = Pick<
  HistoryRowProps,
  'onMenu' | 'onOpen' | 'onRenamed'
> & {
  readonly items: readonly AgentHistoryItem[];
  readonly selectedId: string | undefined;
  /** The id of the row Tab stops at. */
  readonly tabStop: string | undefined;
  /** The id of the row whose menu is open. */
  readonly menuOf: string | undefined;
  /** The id of the row being renamed. */
  readonly renaming: string | undefined;
};

/** The conversations under the names of their groups. */
export const HistoryGroups = ({
  items,
  menuOf,
  renaming,
  selectedId,
  tabStop,
  ...handlers
}: HistoryGroupsProps) => {
  const { t } = useAgentTranslation();
  const id = useId();
  const titles: Record<HistoryGroupKey, string> = {
    pinned: t('history.group.pinned', 'Pinned'),
    today: t('history.group.today', 'Today'),
    previous7Days: t('history.group.previous7Days', 'Previous 7 Days'),
    earlier: t('history.group.earlier', 'Earlier'),
  };
  return historyGroups(items).map((group) => (
    <section key={group.key}>
      <h3 className="str-agents__history__group" id={`${id}${group.key}`}>
        {titles[group.key]}
      </h3>
      <ul
        aria-labelledby={`${id}${group.key}`}
        className="str-agents__history__rows"
      >
        {group.items.map((item) => (
          <HistoryRow
            isMenuOpen={item.id === menuOf}
            isRenaming={item.id === renaming}
            isSelected={item.id === selectedId}
            isTabStop={item.id === tabStop}
            item={item}
            key={item.id}
            {...handlers}
          />
        ))}
      </ul>
    </section>
  ));
};
