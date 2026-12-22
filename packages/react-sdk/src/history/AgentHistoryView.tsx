import type {
  AgentHistoryItem,
  AgentHistoryList,
  AgentHistoryListValue,
  AgentHistoryState,
  AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import {
  useAgentHistoryList,
  useIsomorphicLayoutEffect,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  IconChats,
  IconEdit,
  IconExclamationCircleFill,
  IconSearch,
  IconSidebar,
} from '../icons.js';
import { isInputMethodKey } from '../internal/isInputMethodKey.js';
import { cx } from '../internal/utils.js';
import { useOverflowEdges } from '../internal/useOverflowEdges.js';
import { useAgentTranslation } from '../i18n/index.js';
import { useLayoutContext } from './AgentHistoryLayout.js';
import { DeleteConversationDialog } from './DeleteConversationDialog.js';
import { HistoryGroups } from './HistoryGroups.js';
import { HistoryNote } from './HistoryNote.js';
import { HistoryRowMenu } from './HistoryRowMenu.js';
import { moreButtonIn, rowIn, rowsIn } from './rows.js';
import { SearchField } from './SearchField.js';
import { useLoadMore } from './useLoadMore.js';
import { useRowActions } from './useRowActions.js';
import { useTabStop } from './useTabStop.js';

export type AgentHistoryViewProps = {
  /** The conversations it lists, such as `useAgentHistoryState`'s. */
  readonly state: AgentHistoryState;
  /**
   * A list of `state` to show in place of every conversation, such as `useAgentHistoryList`'s for
   * the tab picked. The search then stays within its filter. A list with a query is a search
   * itself, so there is no other one beside it. While it is `idle`, or undefined, every
   * conversation shows.
   */
  readonly list?: AgentHistoryList | undefined;
  /** The id of the conversation on screen, whose row is marked. */
  readonly selectedId?: string | undefined;
  /**
   * Called for a pick, but not of the conversation that `selectedId` says is on screen: that only
   * closes a sidebar over it.
   */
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
const bodyOf = (value: AgentHistoryStateValue | AgentHistoryListValue) => {
  const { hasMore, items, status } = value;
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
  // The history's own list has no query.
  if (!('query' in value)) {
    return 'empty';
  }
  // Nothing is said while a search is under way, which would flash between keystrokes.
  if (value.isSearching) {
    return 'searching';
  }
  return value.query.trim() ? 'noResults' : 'empty';
};

/**
 * What is typed in the search of `state`, or of `list` once one is given, and what the view shows:
 * what that found, or before it has, all there is to search.
 */
const useShown = (
  state: AgentHistoryState,
  list: AgentHistoryList | undefined,
) => {
  const all = useStateStore(state.state);
  const given = useStateStore(list?.state);
  const searched = list ?? state;
  const [typed, setTyped] = useState<{
    readonly text: string;
    /**
     * What it searches. With another one, as for another tab, or one that has a query by now,
     * the search is over.
     */
    readonly searched: AgentHistoryState | AgentHistoryList;
  }>();
  // Two queries can't be sent as one: an "or" in either would find what the other leaves out.
  const canSearch = !given?.query.trim();
  const isOver =
    typed !== undefined && (typed.searched !== searched || !canSearch);
  if (isOver) {
    setTyped(undefined);
  }
  const text = isOver ? undefined : typed?.text;
  const isBlank = !text?.trim();
  const search = useAgentHistoryList(state, {
    filter: isBlank ? undefined : given?.filter,
    query: isBlank ? undefined : text,
    // Nobody else can: the list is the view's own.
    reloadsWithHistory: true,
  });
  const found = useStateStore(search?.state);
  const shown = {
    canSearch,
    /** What is typed, or undefined while the search is closed. */
    search: text,
    setSearch: (to: string | undefined) =>
      setTyped(to === undefined ? undefined : { searched, text: to }),
  };
  // The first answer to a search is not in yet, as opposed to a retry of one that failed.
  const isFirst = found?.status === 'loading' && found.isSearching;
  if (!isBlank && search && found && found.status !== 'idle' && !isFirst) {
    return { ...shown, source: search, value: found };
  }
  return list && given && given.status !== 'idle'
    ? { ...shown, source: list, value: given }
    : { ...shown, source: state, value: all };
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

/**
 * An agent's past conversations as a sidebar: a new chat, a search, and the conversations by
 * day, with `footer` under them. Each can be pinned, renamed and deleted from the menu of its row,
 * which Right or a long press reaches. Up and Down move between the rows, one stop for Tab.
 * In an `AgentHistoryLayout` it has a button that closes it. The search is the view's own: what it
 * finds never shows in `state`.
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
  list,
  onNewChat,
  onOpen,
  selectedId,
  state,
}: AgentHistoryViewProps) => {
  const { t } = useAgentTranslation();
  const { canSearch, search, setSearch, source, value } = useShown(state, list);
  const body = bodyOf(value);
  const around = useLayoutContext();

  const scroller = useRef<HTMLDivElement>(null);
  const newChatButton = useRef<HTMLButtonElement>(null);
  const { action, refused, rows, ...actions } = useRowActions({
    isShown: around?.layout.isOpen ?? true,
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
  useIsomorphicLayoutEffect(() => {
    // Another list starts at its top, not where the one before was.
    if (scroller.current) {
      scroller.current.scrollTop = 0;
    }
  }, [source]);
  const { onScroll, start: isScrolled } = useOverflowEdges(scroller, 'y');
  const { end, ...nextPage } = useLoadMore(source, value, scroller);
  const { stop, ...rowFocus } = useTabStop(scroller, rows, selectedId);

  const isSearching = search !== undefined;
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
    setSearch(undefined);
  };
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (isSearching && event.key === 'Escape' && !isInputMethodKey(event)) {
      event.preventDefault();
      cancelSearch();
    }
  };

  const onListKeyDown = (event: KeyboardEvent) => {
    cancelOnEscape(event);
    const { current } = scroller;
    const { id } = (event.target as HTMLElement).dataset;
    const row = rowIn(current, id);
    // With a modifier an arrow is the browser's, such as for going back.
    if (!current || !row || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const isRtl = getComputedStyle(current).direction === 'rtl';
    const buttons = rowsIn(current);
    const at = buttons.indexOf(row);
    const to = {
      ArrowDown: buttons[at + 1],
      ArrowUp: buttons[at - 1],
      [isRtl ? 'ArrowLeft' : 'ArrowRight']: moreButtonIn(current, id),
      [isRtl ? 'ArrowRight' : 'ArrowLeft']: row,
    };
    if (event.key in to) {
      event.preventDefault();
      to[event.key as keyof typeof to]?.focus();
    }
  };

  const closeLabel = t('history.close.label', 'Close sidebar');
  const searchLabel = t('history.search.label', 'Search');
  return (
    <div className={cx('str-agents', 'str-agents__history', className)}>
      <div className="str-agents__history__header" onKeyDown={cancelOnEscape}>
        {around && (
          <button
            aria-label={closeLabel}
            className="str-agents__history__icon-button str-agents__history__close"
            onClick={around.layout.toggle}
            title={closeLabel}
            type="button"
          >
            <IconSidebar />
          </button>
        )}
        {isSearching ? (
          <SearchField
            onCancel={cancelSearch}
            onDown={() => rowsIn(scroller.current)[0]?.focus()}
            onSearch={setSearch}
            search={search}
          />
        ) : canSearch ? (
          <button
            aria-label={searchLabel}
            className="str-agents__history__icon-button str-agents__history__search-button"
            disabled={body === 'empty'}
            onClick={() => setSearch('')}
            ref={searchButton}
            title={searchLabel}
            type="button"
          >
            <IconSearch />
          </button>
        ) : null}
      </div>
      <div
        className="str-agents__history__new-chat"
        data-scrolled={isScrolled ? '' : undefined}
      >
        <button
          className="str-agents__history__new-chat-button"
          onClick={() => {
            onNewChat();
            around?.closeOverlay();
          }}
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
          onOpen={(item) => {
            // Opened again it would start over, hanging up a call on it.
            if (item.id !== selectedId) {
              onOpen(item);
            }
            around?.closeOverlay();
          }}
          onRenamed={actions.endRename}
          renaming={rowOf('rename')}
          selectedId={selectedId}
          tabStop={stop}
        />
        {/* Above the placeholders: pushed out of view by one, it would come back into it as a
            page fails, and ask for that page again. */}
        <div className="str-agents__history__end" ref={end} />
        {body === 'list' && value.isLoadingMore && <Placeholder />}
        {body === 'list' && nextPage.hasFailed && (
          <div className="str-agents__history__page-failed" role="alert">
            {t('history.failed.title', "Couldn't load conversations")}
            <button
              className="str-agents__button str-agents__button--secondary"
              onClick={() => {
                void nextPage.load();
                // As with the Retry of a whole list, which goes as the read starts.
                scroller.current?.focus();
              }}
              type="button"
            >
              {t('common.retry.label', 'Retry')}
            </button>
          </div>
        )}
        {body === 'loading' && <Placeholders />}
        {body === 'failed' && (
          <div className="str-agents__history__message" role="alert">
            <HistoryNote
              icon={<IconExclamationCircleFill />}
              title={t('history.failed.title', "Couldn't load conversations")}
            >
              <button
                className="str-agents__button str-agents__button--primary"
                onClick={() => {
                  void source.reload();
                  // The button goes as the read starts. The rows are the next Tab from here.
                  scroller.current?.focus();
                }}
                type="button"
              >
                {t('common.retry.label', 'Retry')}
              </button>
            </HistoryNote>
          </div>
        )}
        {body === 'empty' && (
          <div className="str-agents__history__message">
            <HistoryNote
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
            <HistoryNote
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
