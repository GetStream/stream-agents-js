import type {
  AgentHistoryItem,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import {
  historyGroups,
  type HistoryGroupKey,
  useIsomorphicLayoutEffect,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import {
  IconChats,
  IconEdit,
  IconExclamationCircleFill,
  IconSearch,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import { useOverflowEdges } from '../internal/useOverflowEdges.js';
import { useAgentTranslation } from '../i18n/index.js';
import { DeleteConversationDialog } from './DeleteConversationDialog.js';
import { HistoryRow, type HistoryRowProps } from './HistoryRow.js';
import { HistoryRowMenu } from './HistoryRowMenu.js';
import { moreButtonIn, rowIn, rowsIn } from './rows.js';
import { SearchField } from './SearchField.js';
import { useLoadMore } from './useLoadMore.js';
import { useRowActions } from './useRowActions.js';
import { useTabStop } from './useTabStop.js';

export type AgentHistoryViewProps = {
  /** The conversations it lists, such as `useAgentHistoryState`'s. */
  readonly state: AgentHistoryState;
  /** The id of the conversation on screen, whose row is marked. */
  readonly selectedId?: string | undefined;
  readonly onOpen: (item: AgentHistoryItem) => void;
  /** Called for New chat, and once the conversation on screen has been deleted. */
  readonly onNewChat: () => void;
  /** Shown under the list, such as who is signed in. */
  readonly footer?: ReactNode;
  readonly className?: string | undefined;
};

/** How long a read takes before placeholders show, so a quick one doesn't flash them. */
const PLACEHOLDERS_AFTER_MS = 300;
/** As many as fill the list's room in the design. */
const PLACEHOLDER_ROWS = 11;
const NO_ROWS: readonly AgentHistoryItem[] = [];

/** What the list's room shows. */
const bodyOf = ({
  hasMore,
  items,
  search,
  searched,
  status,
}: AgentHistoryStateValue) => {
  // Rows left from before a search that failed answer something else than what is typed.
  if (status !== 'ready') {
    return status;
  }
  if (items.length > 0) {
    return 'list';
  }
  // Every loaded row was deleted: the next page is on its way.
  if (hasMore) {
    return 'loading';
  }
  // Nothing is said while a search is under way, which would flash between keystrokes.
  if (searched !== search) {
    return 'searching';
  }
  return search.trim() ? 'noResults' : 'empty';
};

const Placeholder = () => (
  <div aria-hidden className="str-agents__history__placeholder">
    <div className="str-agents__history__placeholder-bar str-agents__shimmer" />
  </div>
);

const Placeholders = () => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), PLACEHOLDERS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown
    ? Array.from({ length: PLACEHOLDER_ROWS }, (_, at) => (
        <Placeholder key={at} />
      ))
    : null;
};

type NoteProps = {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
};

/** What the list's room says when it has no rows. */
const Note = ({ children, description, icon, title }: NoteProps) => (
  <div className="str-agents__history__note">
    <span className="str-agents__history__note-icon">{icon}</span>
    <div className="str-agents__history__note-title">{title}</div>
    {description && (
      <div className="str-agents__history__note-description">{description}</div>
    )}
    {children}
  </div>
);

type HistoryGroupsProps = Pick<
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

const HistoryGroups = ({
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

/**
 * An agent's past conversations as a sidebar: a new chat, a search, and the conversations by
 * day, with `footer` under them. Each can be pinned, renamed and deleted from the menu of its row,
 * which Right or a long press reaches. Up and Down move between the rows, one stop for Tab.
 *
 * ```tsx
 * const history = useAgentHistoryState(agent, { conversation });
 * history && (
 *   <AgentHistoryView
 *     onNewChat={() => open(undefined)}
 *     onOpen={(item) => open(item.id)}
 *     selectedId={sessionId}
 *     state={history}
 *   />
 * );
 * ```
 */
export const AgentHistoryView = ({
  className,
  footer,
  onNewChat,
  onOpen,
  selectedId,
  state,
}: AgentHistoryViewProps) => {
  const { t } = useAgentTranslation();
  const value = useStateStore(state.state);
  const { isLoadingMore, search } = value;
  const body = bodyOf(value);

  const scroller = useRef<HTMLDivElement>(null);
  const newChatButton = useRef<HTMLButtonElement>(null);
  const { action, refused, rows, ...actions } = useRowActions({
    items: body === 'list' ? value.items : NO_ROWS,
    list: scroller,
    newChatButton,
    onNewChat,
    selectedId,
    state,
  });
  /** The id of the row that `kind` is under way for. */
  const rowOf = (kind: 'menu' | 'rename') =>
    action?.kind === kind ? action.item.id : undefined;
  const { onScroll, start: isScrolled } = useOverflowEdges(scroller, 'y');
  const end = useLoadMore(state, value, scroller);
  const { stop, ...rowFocus } = useTabStop(scroller, rows, selectedId);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // One made before this showed has its field too: the list is not whole.
  const isSearching = isSearchOpen || search !== '';
  const searchButton = useRef<HTMLButtonElement>(null);
  const returnsFocus = useRef(false);
  useIsomorphicLayoutEffect(() => {
    const button = searchButton.current;
    if (!button) {
      return;
    }
    const hasFocus = returnsFocus.current || document.activeElement === button;
    returnsFocus.current = false;
    if (hasFocus) {
      // Disabled, as when there turn out to be no conversations, it would lose focus.
      (button.disabled ? newChatButton.current : button)?.focus();
    }
  }, [body, isSearching]);
  const cancelSearch = () => {
    returnsFocus.current = true;
    setIsSearchOpen(false);
    state.setSearch('');
  };
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (
      isSearching &&
      event.key === 'Escape' &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      cancelSearch();
    }
  };

  const onListKeyDown = (event: KeyboardEvent) => {
    cancelOnEscape(event);
    const list = scroller.current;
    const { id } = (event.target as HTMLElement).dataset;
    const row = rowIn(list, id);
    // With a modifier an arrow is the browser's, such as for going back.
    if (!list || !row || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const isRtl = getComputedStyle(list).direction === 'rtl';
    const buttons = rowsIn(list);
    const at = buttons.indexOf(row);
    const to = {
      ArrowDown: buttons[at + 1],
      ArrowUp: buttons[at - 1],
      [isRtl ? 'ArrowLeft' : 'ArrowRight']: moreButtonIn(list, id),
      [isRtl ? 'ArrowRight' : 'ArrowLeft']: row,
    };
    if (event.key in to) {
      event.preventDefault();
      to[event.key as keyof typeof to]?.focus();
    }
  };

  const searchLabel = t('history.search.label', 'Search');
  return (
    <div className={cx('str-agents', 'str-agents__history', className)}>
      <div className="str-agents__history__header" onKeyDown={cancelOnEscape}>
        {isSearching ? (
          <SearchField
            onCancel={cancelSearch}
            onDown={() => rowsIn(scroller.current)[0]?.focus()}
            onSearch={(text) => {
              // Stays open once emptied, a search made before this showed included.
              setIsSearchOpen(true);
              state.setSearch(text);
            }}
            search={search}
            takesFocus={isSearchOpen}
          />
        ) : (
          <button
            aria-label={searchLabel}
            className="str-agents__history__search-button"
            disabled={body === 'empty'}
            onClick={() => setIsSearchOpen(true)}
            ref={searchButton}
            title={searchLabel}
            type="button"
          >
            <IconSearch />
          </button>
        )}
      </div>
      <div
        className="str-agents__history__new-chat"
        data-scrolled={isScrolled ? '' : undefined}
      >
        <button
          className="str-agents__history__new-chat-button"
          onClick={onNewChat}
          ref={newChatButton}
          type="button"
        >
          <IconEdit />
          {t('history.newChat.label', 'New chat')}
        </button>
      </div>
      <div
        aria-busy={body === 'loading' || undefined}
        className="str-agents__history__list"
        onKeyDown={onListKeyDown}
        onScroll={onScroll}
        ref={scroller}
        tabIndex={-1}
        {...rowFocus}
      >
        <HistoryGroups
          items={rows}
          menuOf={rowOf('menu')}
          onMenu={actions.toggleMenu}
          onOpen={onOpen}
          onRenamed={actions.endRename}
          renaming={rowOf('rename')}
          selectedId={selectedId}
          tabStop={stop}
        />
        {/* Above the placeholders: pushed out of view by one, it would come back into it as a
            page fails, and ask for that page again. */}
        <div className="str-agents__history__end" ref={end} />
        {body === 'list' && isLoadingMore && <Placeholder />}
        {body === 'loading' && <Placeholders />}
        {body === 'failed' && (
          <div className="str-agents__history__message" role="alert">
            <Note
              icon={<IconExclamationCircleFill />}
              title={t('history.failed.title', "Couldn't load conversations")}
            >
              <button
                className="str-agents__button str-agents__button--primary"
                onClick={() => {
                  void state.reload();
                  // The button goes as the read starts. The rows are the next Tab from here.
                  scroller.current?.focus();
                }}
                type="button"
              >
                {t('common.retry.label', 'Retry')}
              </button>
            </Note>
          </div>
        )}
        {body === 'empty' && (
          <div className="str-agents__history__message">
            <Note
              description={t(
                'history.empty.description',
                'Start a chat and it will show up here',
              )}
              icon={<IconChats />}
              title={t('history.empty.title', 'No conversations yet')}
            />
          </div>
        )}
        {/* Always there: a screen reader announces only what changes in it. */}
        <div className="str-agents__history__message" role="status">
          {body === 'noResults' && (
            <Note
              description={t(
                'history.noResults.description',
                'Try another word or check the spelling',
              )}
              icon={<IconSearch />}
              title={t('history.noResults.title', 'No conversations found')}
            />
          )}
        </div>
      </div>
      <div className="str-agents__history__notice-place">
        {refused !== undefined && (
          <div
            className="str-agents__history__notice"
            key={refused}
            role="alert"
          >
            {t('history.changeFailed.text', "Couldn't save that change")}
          </div>
        )}
      </div>
      {action?.kind === 'menu' && (
        <HistoryRowMenu
          button={() => moreButtonIn(scroller.current, action.item.id)}
          isPinned={action.item.isPinned}
          key={action.item.id}
          onClose={actions.closeMenu}
          onDelete={() => actions.askToDelete(action.item)}
          onPin={() => actions.pin(action.item)}
          onRename={() => actions.startRename(action.item)}
        />
      )}
      {action?.kind === 'delete' && (
        <DeleteConversationDialog
          onCancel={actions.cancelDelete}
          onDelete={() => void actions.confirmDelete(action.item)}
          title={action.item.title}
        />
      )}
      {footer && <div className="str-agents__history__footer">{footer}</div>}
    </div>
  );
};
