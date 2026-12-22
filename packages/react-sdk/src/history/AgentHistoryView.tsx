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
  type RefObject,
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
  IconXmarkSmall,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import { useOverflowEdges } from '../internal/useOverflowEdges.js';
import { useAgentTranslation } from '../i18n/index.js';
import { HistoryRow } from './HistoryRow.js';

export type AgentHistoryViewProps = {
  /** The conversations it lists, such as `useAgentHistoryState`'s. */
  readonly state: AgentHistoryState;
  /** The id of the conversation on screen, whose row is marked. */
  readonly selectedId?: string | undefined;
  readonly onOpen: (item: AgentHistoryItem) => void;
  readonly onNewChat: () => void;
  /** Shown under the list, such as who is signed in. */
  readonly footer?: ReactNode;
  readonly className?: string | undefined;
};

/** How long a read takes before placeholders show, so a quick one doesn't flash them. */
const PLACEHOLDERS_AFTER_MS = 300;
/** As many as fill the list's room in the design. */
const PLACEHOLDER_ROWS = 11;

/** What the list's room shows. */
const bodyOf = ({
  error,
  hasMore,
  items,
  search,
  searched,
  status,
}: AgentHistoryStateValue) => {
  if (items.length > 0) {
    return 'list';
  }
  if (status === 'loading') {
    return 'loading';
  }
  if (status === 'failed' || error !== undefined) {
    return 'failed';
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

const rowsIn = (list: HTMLElement | null) => [
  ...(list?.querySelectorAll<HTMLButtonElement>('.str-agents__history__open') ??
    []),
];

/**
 * Which row Tab stops at: the one last in focus, else the open conversation's, else the first.
 * Also keeps focus on a row the list draws anew, as when a refresh moves it to another group.
 */
const useTabStop = (
  list: RefObject<HTMLElement | null>,
  items: readonly AgentHistoryItem[],
  selectedId: string | undefined,
) => {
  const [lastFocused, setLastFocused] = useState<string>();
  const inFocus = useRef<string>(undefined);
  const stop =
    [lastFocused, selectedId].find((id) =>
      items.some((item) => item.id === id),
    ) ?? items[0]?.id;
  useIsomorphicLayoutEffect(() => {
    if (
      inFocus.current === undefined ||
      document.activeElement !== document.body
    ) {
      return;
    }
    const row = rowsIn(list.current).find(
      ({ dataset }) => dataset.id === inFocus.current,
    );
    inFocus.current = row?.dataset.id;
    row?.focus({ preventScroll: true });
  }, [items, list]);
  return {
    onBlur: () => {
      inFocus.current = undefined;
    },
    onFocus: ({ target }: { readonly target: HTMLElement }) => {
      const { id } = target.dataset;
      if (id !== undefined) {
        inFocus.current = id;
        setLastFocused(id);
      }
    },
    stop,
  };
};

/**
 * Loads the next page as the end of the list comes into view. It is observed anew with each
 * change of the list, since an observer says nothing of an end that stayed in view. A page that
 * failed changes no list, so it waits for a scroll.
 */
const useLoadMore = (
  state: AgentHistoryState,
  { hasMore, items }: AgentHistoryStateValue,
  scroller: RefObject<HTMLElement | null>,
) => {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (
      !hasMore ||
      !end.current ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.at(-1)?.isIntersecting) {
          void state.loadMore();
        }
      },
      { root: scroller.current },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [hasMore, items, scroller, state]);
  return end;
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

type SearchFieldProps = {
  readonly search: string;
  readonly takesFocus: boolean;
  readonly onSearch: (text: string) => void;
  readonly onCancel: () => void;
  /** Goes to the first result. */
  readonly onDown: () => void;
};

const SearchField = ({
  onCancel,
  onDown,
  onSearch,
  search,
  takesFocus,
}: SearchFieldProps) => {
  const { t } = useAgentTranslation();
  const input = useRef<HTMLInputElement>(null);
  const label = t('history.search.label', 'Search');
  return (
    <div className="str-agents__history__search" role="search">
      <div className="str-agents__history__search-field">
        <IconSearch />
        <input
          aria-label={label}
          autoComplete="off"
          autoFocus={takesFocus}
          className="str-agents__history__search-input"
          onChange={(event) => onSearch(event.target.value)}
          onKeyDown={(event) => {
            // The keys of an input method choosing a word are its own.
            if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onDown();
            }
          }}
          placeholder={label}
          ref={input}
          type="search"
          value={search}
        />
        {search && (
          <button
            aria-label={t(
              'history.search.clear.accessibilityLabel',
              'Clear search',
            )}
            className="str-agents__history__search-clear"
            onClick={() => {
              onSearch('');
              input.current?.focus();
            }}
            type="button"
          >
            <IconXmarkSmall />
          </button>
        )}
      </div>
      <button
        className="str-agents__history__search-cancel"
        onClick={onCancel}
        type="button"
      >
        {t('history.search.cancel.label', 'Cancel')}
      </button>
    </div>
  );
};

type HistoryGroupsProps = {
  readonly items: readonly AgentHistoryItem[];
  readonly selectedId: string | undefined;
  /** The id of the row Tab stops at. */
  readonly tabStop: string | undefined;
  readonly onOpen: (item: AgentHistoryItem) => void;
};

const HistoryGroups = ({
  items,
  onOpen,
  selectedId,
  tabStop,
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
            isSelected={item.id === selectedId}
            isTabStop={item.id === tabStop}
            item={item}
            key={item.id}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  ));
};

/**
 * An agent's past conversations as a sidebar: a new chat, a search, and the conversations by
 * day, with `footer` under them. Up and Down move between the rows, which are one stop for Tab.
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
  const { isLoadingMore, items, search } = value;
  const body = bodyOf(value);

  const scroller = useRef<HTMLDivElement>(null);
  const { onScroll, start: isScrolled } = useOverflowEdges(scroller, 'y');
  const end = useLoadMore(state, value, scroller);
  const { stop, ...rowFocus } = useTabStop(scroller, items, selectedId);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // One made before this showed has its field too: the list is not whole.
  const isSearching = isSearchOpen || search !== '';
  const searchButton = useRef<HTMLButtonElement>(null);
  const newChatButton = useRef<HTMLButtonElement>(null);
  const returnsFocus = useRef(false);
  useEffect(() => {
    if (!isSearching && returnsFocus.current) {
      returnsFocus.current = false;
      const button = searchButton.current;
      // Disabled when there turn out to be no conversations.
      (button?.disabled ? newChatButton.current : button)?.focus();
    }
  }, [isSearching]);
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
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const rows = rowsIn(scroller.current);
    const at = rows.indexOf(event.target as HTMLButtonElement);
    if (step && at >= 0) {
      event.preventDefault();
      rows[at + step]?.focus();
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
        {...rowFocus}
      >
        <HistoryGroups
          items={items}
          onOpen={onOpen}
          selectedId={selectedId}
          tabStop={stop}
        />
        {items.length > 0 && isLoadingMore && <Placeholder />}
        {/* Above the placeholders, which would push it out of a short list's view. */}
        <div className="str-agents__history__end" ref={end} />
        {body === 'loading' && <Placeholders />}
        {body === 'failed' && (
          <div className="str-agents__history__message" role="alert">
            <Note
              icon={<IconExclamationCircleFill />}
              title={t('history.failed.title', "Couldn't load conversations")}
            >
              <button
                className="str-agents__button str-agents__button--primary"
                onClick={() => void state.reload()}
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
      {footer && <div className="str-agents__history__footer">{footer}</div>}
    </div>
  );
};
