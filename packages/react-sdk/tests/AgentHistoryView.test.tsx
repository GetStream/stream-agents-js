import {
  type AgentHistoryItem,
  type AgentHistoryList,
  type AgentHistoryListValue,
  AgentHistoryState,
  type AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentHistoryView } from '../src/index.js';
import {
  buttonsNamed,
  byLabel,
  click,
  keyDown,
  queryByLabel,
  render,
  typeInto,
} from './render.js';

const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return date;
};

const item = (
  id: string,
  days: number,
  more: Partial<AgentHistoryItem> = {},
): AgentHistoryItem => ({
  id,
  isPinned: false,
  lastActiveAt: daysAgo(days),
  title: `Chat ${id}`,
  ...more,
});

const ITEMS = [
  item('today', 0),
  item('week', 3),
  item('old', 30, { title: undefined }),
  item('pinned', 60, { isPinned: true }),
];

const show = (
  value: Partial<AgentHistoryStateValue> = { items: ITEMS },
  selectedId?: string,
) => {
  const state = AgentHistoryState.preview(value);
  const makeList = vi.spyOn(state, 'createList');
  const onOpen = vi.fn();
  const onNewChat = vi.fn();
  const view = (selected = selectedId, list?: AgentHistoryList) => (
    <AgentHistoryView
      list={list}
      onNewChat={onNewChat}
      onOpen={onOpen}
      selectedId={selected}
      state={state}
    />
  );
  const { container, rerender, unmount } = render(view());
  return {
    container,
    onNewChat,
    onOpen,
    madeList: makeList,
    /** The list the view searches with. */
    found: () => makeList.mock.results[0]!.value as AgentHistoryList,
    select: (id: string) => rerender(view(id)),
    showList: (list: AgentHistoryList | undefined) =>
      rerender(view(selectedId, list)),
    state,
    unmount,
  };
};

function publish(
  state: AgentHistoryState,
  value: Partial<AgentHistoryStateValue>,
): void;
function publish(
  list: AgentHistoryList,
  value: Partial<AgentHistoryListValue>,
): void;
function publish(
  { state }: { state: { partialNext: (value: object) => void } },
  value: object,
) {
  act(() => state.partialNext(value));
}
/** What is typed in the search, or undefined while it is closed. */
const typedIn = (container: HTMLElement) =>
  container.querySelector<HTMLInputElement>('input[type="search"]')?.value;

const rows = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLButtonElement>(
    '.str-agents__history__open',
  ),
];
const titles = (container: HTMLElement) =>
  rows(container).map((row) => row.textContent);
/** The rows Tab stops at. */
const stops = (container: HTMLElement) =>
  rows(container)
    .filter((row) => row.tabIndex === 0)
    .map((row) => row.textContent);
const placeholders = (container: HTMLElement) =>
  container.querySelectorAll('.str-agents__history__placeholder');
const moreOf = (row: HTMLElement) =>
  byLabel(row.closest('li')!, 'More options') as HTMLButtonElement;
const menuOf = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[role="menu"]');
const itemsOf = (container: HTMLElement) =>
  [...container.querySelectorAll('[role="menuitem"]')].map(
    (each) => each.textContent,
  );
/** Opens the menu of the conversation `id` and chooses `label` in it. */
const choose = (container: HTMLElement, id: string, label: string) => {
  click(moreOf(rows(container).find(({ dataset }) => dataset.id === id)!));
  click(buttonsNamed(menuOf(container)!, label)[0]!);
};
/** `ITEMS` once `id` was active today, which moves it to another group. */
const moved = (id: string) =>
  ITEMS.map((each) =>
    each.id === id ? { ...each, lastActiveAt: new Date() } : each,
  );
/** An answer of the server's, for a test to give. */
const deferred = () => {
  let resolve: (isMade: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((given) => {
    resolve = given;
  });
  return { promise, resolve };
};
const pointer = (element: Element, type: string, init: PointerEventInit = {}) =>
  act(() => {
    element.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerType: 'touch', ...init }),
    );
  });
const scroll = (element: Element) =>
  act(() => {
    element.dispatchEvent(new Event('scroll'));
  });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AgentHistoryView', () => {
  describe('the list', () => {
    it('shows the groups in order, the open conversation marked', () => {
      const { container } = show({ items: ITEMS }, 'week');

      expect(
        [...container.querySelectorAll('h3')].map((title) => title.textContent),
      ).toEqual(['Pinned', 'Today', 'Previous 7 Days', 'Earlier']);
      expect(titles(container)).toEqual([
        'Chat pinned',
        'Chat today',
        'Chat week',
        'New conversation',
      ]);
      expect(
        [...container.querySelectorAll('[aria-current="page"]')].map(
          (row) => row.textContent,
        ),
      ).toEqual(['Chat week']);
    });

    it('opens with a click or Enter', () => {
      const { container, onOpen } = show();
      const row = rows(container)[1]!;

      // A button, whose Enter the browser turns into a click unless a handler stops it.
      expect(row.tagName).toBe('BUTTON');
      const enter = new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
      });
      act(() => row.dispatchEvent(enter));
      expect(enter.defaultPrevented).toBe(false);
      click(row);

      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onOpen.mock.calls[0]?.[0]).toMatchObject({ id: 'today' });
    });

    it('opens nothing for the conversation already open, which that would restart', () => {
      const { container, onOpen, select } = show({ items: ITEMS }, 'today');
      const [, today, week] = rows(container);
      click(today!);
      expect(onOpen).not.toHaveBeenCalled();

      click(week!);
      select('week');
      click(week!);
      click(today!);
      expect(onOpen.mock.calls.map(([{ id }]) => id)).toEqual([
        'week',
        'today',
      ]);
    });

    it('starts a new chat, and shows the footer only when there is one', () => {
      const { container, onNewChat, state } = show();
      click(buttonsNamed(container, 'New chat')[0]!);
      expect(onNewChat).toHaveBeenCalledTimes(1);
      expect(
        container.querySelector('.str-agents__history__footer'),
      ).toBeNull();

      const { container: withFooter } = render(
        <AgentHistoryView
          footer={<p>Ana</p>}
          onNewChat={onNewChat}
          onOpen={() => undefined}
          state={state}
        />,
      );
      expect(
        withFooter.querySelector('.str-agents__history__footer')?.textContent,
      ).toBe('Ana');
    });

    it('moves between rows with Up and Down, one stop for Tab', () => {
      const { container } = show({ items: ITEMS }, 'today');
      const [pinned, today, week] = rows(container);
      expect(stops(container)).toEqual(['Chat today']);

      act(() => today!.focus());
      keyDown(today!, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(week);
      expect(stops(container)).toEqual(['Chat week']);

      keyDown(week!, { key: 'ArrowUp' });
      keyDown(today!, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(pinned);
      // It stays at the ends.
      keyDown(pinned!, { key: 'ArrowUp' });
      expect(document.activeElement).toBe(pinned);
      expect(stops(container)).toEqual(['Chat pinned']);
    });

    it('starts the Tab stop on the first row while none is open', () => {
      const { container } = show();
      expect(stops(container)).toEqual(['Chat pinned']);
    });

    it('gives the Tab stop to another row when its own goes, moving no focus', () => {
      const { container, state } = show();
      const week = rows(container)[2]!;
      act(() => week.focus());
      expect(stops(container)).toEqual(['Chat week']);

      publish(state, { items: ITEMS.filter(({ id }) => id !== 'week') });
      expect(stops(container)).toEqual(['Chat today']);
      expect(rows(container)).not.toContain(document.activeElement);
    });

    it('keeps focus on a row that a refresh moves to another group', () => {
      const { container, state } = show();
      act(() => rows(container)[2]!.focus());

      publish(state, {
        items: ITEMS.map((each) =>
          each.id === 'week' ? { ...each, lastActiveAt: new Date() } : each,
        ),
      });
      expect(document.activeElement?.textContent).toBe('Chat week');
      expect(document.activeElement?.isConnected).toBe(true);
      expect(stops(container)).toEqual(['Chat week']);
    });

    it('keeps focus on the more button of such a row too', () => {
      const { container, state } = show();
      act(() => moreOf(rows(container)[2]!).focus());

      publish(state, { items: moved('week') });
      const row = rows(container).find(({ dataset }) => dataset.id === 'week');
      expect(document.activeElement).toBe(moreOf(row!));
    });

    it('takes no focus back once the person has left the list', () => {
      const { container, state } = show();
      act(() => rows(container)[2]!.focus());
      act(() => rows(container)[2]!.blur());

      publish(state, {
        items: ITEMS.map((each) =>
          each.id === 'week' ? { ...each, lastActiveAt: new Date() } : each,
        ),
      });
      expect(document.activeElement).toBe(document.body);
    });
  });

  describe('search', () => {
    const openSearch = (container: HTMLElement) => {
      click(byLabel(container, 'Search'));
      return container.querySelector('input')!;
    };

    it('searches from its button', () => {
      const { container, state } = show();
      const field = openSearch(container);
      expect(document.activeElement).toBe(field);

      typeInto(field, 'week');
      expect(titles(container)).toEqual(['Chat week']);
      // Whatever else shows the history's own list still has all of it.
      expect(state.state.getLatestValue().items).toHaveLength(4);
      keyDown(field, { key: 'ArrowDown' });
      expect(document.activeElement?.textContent).toBe('Chat week');

      act(() => field.focus());
      keyDown(field, { key: 'Escape' });
      expect(typedIn(container)).toBeUndefined();
      expect(titles(container)).toHaveLength(4);
      expect(document.activeElement).toBe(byLabel(container, 'Search'));

      typeInto(openSearch(container), 'week');
      click(buttonsNamed(container, 'Cancel')[0]!);
      expect(titles(container)).toHaveLength(4);
      expect(document.activeElement).toBe(byLabel(container, 'Search'));
    });

    it('cancels with Escape from a result too', () => {
      const { container } = show();
      const field = openSearch(container);
      typeInto(field, 'week');
      keyDown(field, { key: 'ArrowDown' });
      keyDown(document.activeElement!, { key: 'Escape' });

      expect(typedIn(container)).toBeUndefined();
      expect(document.activeElement).toBe(byLabel(container, 'Search'));
    });

    it('goes to New chat when search is disabled as it closes or while in focus', () => {
      const { container, state } = show({ status: 'loading' });
      openSearch(container);
      publish(state, { status: 'ready' });
      click(buttonsNamed(container, 'Cancel')[0]!);
      expect(document.activeElement).toBe(
        buttonsNamed(container, 'New chat')[0],
      );

      const { container: other, state: loading } = show({ status: 'loading' });
      openSearch(other);
      click(buttonsNamed(other, 'Cancel')[0]!);
      expect(document.activeElement).toBe(byLabel(other, 'Search'));
      publish(loading, { status: 'ready' });
      expect(document.activeElement).toBe(buttonsNamed(other, 'New chat')[0]);
    });

    it('empties the field with its clear button, keeping the search open', () => {
      const { container } = show();
      const field = openSearch(container);
      expect(queryByLabel(container, 'Clear search')).toBeUndefined();

      typeInto(field, 'week');
      click(byLabel(container, 'Clear search'));
      expect(typedIn(container)).toBe('');
      expect(titles(container)).toHaveLength(4);
      expect(document.activeElement).toBe(field);
    });

    it('is read again with the history, for what the search finds by then', () => {
      const { madeList } = show();
      expect(madeList).toHaveBeenCalledWith(
        expect.objectContaining({ reloadsWithHistory: true }),
      );
    });

    it('leaves the keys of an input method alone', () => {
      const { container } = show();
      const field = openSearch(container);
      typeInto(field, 'week');
      keyDown(field, { isComposing: true, key: 'ArrowDown' });
      keyDown(field, { isComposing: true, key: 'Escape' });
      // Safari sends the last one once the choice is made, with this code.
      keyDown(field, { key: 'ArrowDown', keyCode: 229 });
      keyDown(field, { key: 'Escape', keyCode: 229 });

      expect(document.activeElement).toBe(field);
      expect(typedIn(container)).toBe('week');
    });
  });

  describe('a list given to it', () => {
    const search = (container: HTMLElement, text: string) => {
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, text);
    };

    it('shows it in place of every conversation, and those while it is idle', () => {
      const { container, showList, state } = show();
      const list = state.createList({ query: 'week' });
      showList(list);
      expect(titles(container)).toEqual(['Chat week']);

      act(() => list.setQuery('today'));
      expect(titles(container)).toEqual(['Chat today']);
      act(() => list.setQuery(''));
      expect(titles(container)).toHaveLength(4);
      showList(undefined);
      expect(titles(container)).toHaveLength(4);
    });

    it('shows how it is being read, not the conversations there are', () => {
      vi.useFakeTimers();
      const { container, showList, state } = show();
      const list = state.createList({ query: 'week' });
      publish(list, { isSearching: true, items: [], status: 'loading' });
      showList(list);
      act(() => vi.advanceTimersByTime(300));
      expect(titles(container)).toEqual([]);
      expect(placeholders(container)).toHaveLength(11);

      const reload = vi.spyOn(list, 'reload').mockResolvedValue();
      publish(list, { isSearching: false, status: 'failed' });
      click(buttonsNamed(container, 'Retry')[0]!);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('searches within its filter', () => {
      const { container, found, showList, state } = show();
      const filter = { project_id: 'health' };
      const list = state.createList({ filter });
      showList(list);
      const searchList = () => found().state.getLatestValue();
      search(container, 'week');
      expect(titles(container)).toEqual(['Chat week']);
      expect(searchList()).toMatchObject({ filter, query: 'week' });
      expect(list.state.getLatestValue().query).toBe('');

      click(buttonsNamed(container, 'Cancel')[0]!);
      expect(searchList()).toMatchObject({ filter: undefined, status: 'idle' });
    });

    it('has no search in one that is a search itself', () => {
      const { container, showList, state } = show();
      const list = state.createList({ filter: { project_id: 'health' } });
      showList(list);
      search(container, 'week');
      act(() => list.setQuery('chat'));
      expect(typedIn(container)).toBeUndefined();
      expect(queryByLabel(container, 'Search')).toBeUndefined();
      expect(titles(container)).toHaveLength(3);

      // Over for good.
      act(() => list.setQuery(' '));
      expect(typedIn(container)).toBeUndefined();
      expect(queryByLabel(container, 'Search')).toBeDefined();
    });

    it('starts at the top, as a search and the list after it do', () => {
      const { container, showList, state } = show();
      const scroller = container.querySelector('.str-agents__history__list')!;
      const list = state.createList({ filter: { project_id: 'health' } });
      scroller.scrollTop = 500;
      publish(state, { items: [...ITEMS] });
      expect(scroller.scrollTop).toBe(500);
      showList(list);
      expect(scroller.scrollTop).toBe(0);

      scroller.scrollTop = 500;
      search(container, 'week');
      expect(scroller.scrollTop).toBe(0);
      scroller.scrollTop = 500;
      click(buttonsNamed(container, 'Cancel')[0]!);
      expect(scroller.scrollTop).toBe(0);
    });

    it('ends the search as another one is given', () => {
      const { container, showList, state } = show();
      search(container, 'week');
      const list = state.createList({ query: 'chat' });
      showList(list);
      expect(typedIn(container)).toBeUndefined();
      expect(titles(container)).toHaveLength(3);

      // Over for good, not only while the other one shows.
      showList(undefined);
      expect(typedIn(container)).toBeUndefined();
      expect(titles(container)).toHaveLength(4);
    });

    it('renames, pins and deletes in it through the history', () => {
      const { container, showList, state } = show();
      showList(state.createList({ query: 'week' }));
      choose(container, 'week', 'Pin');
      expect(
        [...container.querySelectorAll('h3')].map((title) => title.textContent),
      ).toEqual(['Pinned']);
      expect(
        state.state.getLatestValue().items.find(({ id }) => id === 'week')
          ?.isPinned,
      ).toBe(true);
    });
  });

  describe('its states', () => {
    it('says there are none, with search disabled', () => {
      const { container } = show({ items: [] });

      expect(container.textContent).toContain('No conversations yet');
      expect(container.textContent).toContain(
        'Start a chat and it will show up here',
      );
      expect((byLabel(container, 'Search') as HTMLButtonElement).disabled).toBe(
        true,
      );
      expect(buttonsNamed(container, 'New chat')[0]?.disabled).toBe(false);
    });

    it('announces no results', () => {
      const { container } = show();
      // There before its text, which a screen reader needs to announce it.
      const status = container.querySelector('[role="status"]');
      expect(status?.textContent).toBe('');

      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'refund');
      expect(container.querySelector('[role="status"]')).toBe(status);
      expect(status?.textContent).toBe(
        'No conversations foundTry another word or check the spelling',
      );
    });

    it('says no results only for what is typed now, showing the list there was meanwhile', () => {
      const { container, found } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'refund');
      publish(found(), { isSearching: true, status: 'loading' });
      expect(titles(container)).toHaveLength(4);
      expect(container.textContent).not.toContain('No conversations found');

      publish(found(), { isSearching: false, status: 'ready' });
      expect(container.textContent).toContain('No conversations found');

      publish(found(), { isSearching: true, query: 'refunds' });
      expect(titles(container)).toEqual([]);
      expect(container.textContent).not.toContain('No conversations');
    });

    it('says there are none for a blank search, not no results', () => {
      const { container, state } = show({ status: 'loading' });
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, ' ');
      publish(state, { status: 'ready' });
      expect(container.textContent).toContain('No conversations yet');
      expect(container.textContent).not.toContain('No conversations found');
    });

    it('shows placeholders only after 300ms, New chat working meanwhile', () => {
      vi.useFakeTimers();
      const { container, onNewChat, state } = show({ status: 'loading' });
      act(() => vi.advanceTimersByTime(299));
      expect(placeholders(container)).toHaveLength(0);
      expect(container.textContent).not.toContain('No conversations');
      click(buttonsNamed(container, 'New chat')[0]!);
      expect(onNewChat).toHaveBeenCalledTimes(1);

      act(() => vi.advanceTimersByTime(1));
      expect(placeholders(container)).toHaveLength(11);

      publish(state, { items: ITEMS, status: 'ready' });
      expect(placeholders(container)).toHaveLength(0);
    });

    it('offers Retry when nothing loaded', () => {
      const { container, state } = show({
        error: new Error('down'),
        status: 'failed',
      });
      const reload = vi.spyOn(state, 'reload').mockResolvedValue();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Couldn't load conversations",
      );
      expect(container.textContent).not.toContain('No conversations');

      // The button goes as the read starts, and focus stays in the sidebar.
      reload.mockImplementation(async () =>
        state.state.partialNext({ status: 'loading' }),
      );
      const retry = buttonsNamed(container, 'Retry')[0]!;
      act(() => retry.focus());
      click(retry);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(retry.isConnected).toBe(false);
      expect(document.activeElement).toBe(
        container.querySelector('.str-agents__history__list'),
      );
    });

    it('shows a search that failed in place of the list there was', () => {
      vi.useFakeTimers();
      const { container, found, state } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'refund');
      publish(found(), { error: new Error('down'), status: 'failed' });
      expect(titles(container)).toEqual([]);

      const reload = vi.spyOn(found(), 'reload').mockResolvedValue();
      const reloadAll = vi.spyOn(state, 'reload');
      click(buttonsNamed(container, 'Retry')[0]!);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(reloadAll).not.toHaveBeenCalled();

      publish(found(), { status: 'loading' });
      act(() => vi.advanceTimersByTime(300));
      expect(titles(container)).toEqual([]);
      expect(placeholders(container)).toHaveLength(11);

      publish(found(), {
        error: undefined,
        items: [item('refund', 1)],
        status: 'ready',
      });
      expect(titles(container)).toEqual(['Chat refund']);
    });

    it('gives no focus back to a row that a failed search took away', () => {
      const { container, found } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'chat');
      act(() => rows(container)[2]!.focus());
      publish(found(), { items: [], status: 'failed' });
      expect(rows(container)).toHaveLength(0);

      publish(found(), { items: ITEMS, status: 'ready' });
      expect(rows(container)).toHaveLength(4);
      expect(document.activeElement).toBe(document.body);
    });

    it('says there are none after a change that was refused', () => {
      const { container } = show({
        changeError: new Error('refused'),
        items: [],
      });
      expect(container.textContent).toContain('No conversations yet');
      expect(buttonsNamed(container, 'Retry')).toHaveLength(0);
    });

    it('keeps the list over a failed refresh', () => {
      const { container } = show({ error: new Error('down'), items: ITEMS });
      expect(titles(container)).toHaveLength(4);
      expect(container.querySelector('[role="alert"]')).toBeNull();
    });
  });

  describe('more conversations', () => {
    /** Whether the end of the list is in view, as the stubbed observer says. */
    let endInView = false;
    let observers: { notify: () => void }[] = [];
    beforeEach(() => {
      endInView = false;
      observers = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(
            private readonly seen: (
              entries: { isIntersecting: boolean }[],
            ) => void,
          ) {}
          private said: boolean | undefined;
          // As the browser's: it says where a target is once observed, then only as that changes.
          notify = () => {
            if (this.said !== endInView) {
              this.said = endInView;
              this.seen([{ isIntersecting: endInView }]);
            }
          };
          observe() {
            observers.push(this);
            this.notify();
          }
          disconnect() {
            observers = observers.filter((each) => each !== this);
          }
        },
      );
    });

    const scrollTo = (inView: boolean) => {
      endInView = inView;
      act(() => observers.forEach((each) => each.notify()));
    };

    it('loads more as the end comes into view', () => {
      const { container, state } = show({ hasMore: true, items: ITEMS });
      const loadMore = vi.spyOn(state, 'loadMore').mockResolvedValue();
      scrollTo(false);
      expect(loadMore).not.toHaveBeenCalled();
      scrollTo(true);
      expect(loadMore).toHaveBeenCalledTimes(1);

      publish(state, { isLoadingMore: true });
      expect(placeholders(container)).toHaveLength(1);
      // The page came with the end still in view.
      publish(state, {
        isLoadingMore: false,
        items: [...ITEMS, item('more', 40)],
      });
      expect(loadMore).toHaveBeenCalledTimes(2);

      endInView = false;
      publish(state, { items: [...ITEMS, item('more', 40), item('last', 41)] });
      expect(loadMore).toHaveBeenCalledTimes(2);
    });

    it('stops at the last page', () => {
      const { state } = show({ hasMore: true, items: ITEMS });
      const loadMore = vi.spyOn(state, 'loadMore').mockResolvedValue();
      endInView = true;
      publish(state, { hasMore: false, items: [...ITEMS] });
      expect(loadMore).not.toHaveBeenCalled();
      expect(observers).toHaveLength(0);
    });

    it('asks for a page that failed again only on a scroll', () => {
      const { state } = show({ hasMore: true, items: ITEMS });
      const loadMore = vi.spyOn(state, 'loadMore').mockResolvedValue();
      scrollTo(true);
      publish(state, { isLoadingMore: true });
      publish(state, { error: new Error('down'), isLoadingMore: false });
      expect(loadMore).toHaveBeenCalledTimes(1);

      scrollTo(false);
      scrollTo(true);
      expect(loadMore).toHaveBeenCalledTimes(2);
    });

    it('does not ask again for a page that failed while the end stays in view', () => {
      const { container, state } = show({ hasMore: true, items: ITEMS });
      const loadMore = vi.spyOn(state, 'loadMore').mockResolvedValue();
      // A placeholder over the end pushes it out of view, and back into it as it goes.
      const lay = () => {
        const end = container.querySelector('.str-agents__history__end')!;
        scrollTo(
          ![...placeholders(container)].some(
            (each) =>
              each.compareDocumentPosition(end) &
              Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        );
      };
      lay();
      publish(state, { isLoadingMore: true });
      expect(placeholders(container)).toHaveLength(1);
      lay();
      publish(state, { error: new Error('down'), isLoadingMore: false });
      lay();
      expect(loadMore).toHaveBeenCalledTimes(1);
    });

    it('offers to load a page that failed again, until it is there', async () => {
      const { container, state } = show({ hasMore: true, items: ITEMS });
      const retry = () => buttonsNamed(container, 'Retry')[0];
      const answers: (() => void)[] = [];
      const loadMore = vi.spyOn(state, 'loadMore').mockImplementation(() => {
        state.state.partialNext({ isLoadingMore: true });
        return new Promise((resolve) => answers.push(resolve));
      });
      const answer = (value: Partial<AgentHistoryStateValue>) =>
        act(async () => {
          state.state.partialNext({ isLoadingMore: false, ...value });
          answers.pop()!();
        });
      scrollTo(true);
      expect(retry()).toBeUndefined();
      await answer({ error: new Error('down') });
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Couldn't load conversations",
      );
      expect(rows(container)).toHaveLength(ITEMS.length);

      act(() => retry()!.focus());
      click(retry()!);
      expect(loadMore).toHaveBeenCalledTimes(2);
      expect(retry()).toBeUndefined();
      expect(document.activeElement).toBe(
        container.querySelector('.str-agents__history__list'),
      );
      await answer({ error: new Error('still down') });
      expect(retry()).toBeDefined();

      click(retry()!);
      endInView = false;
      await answer({
        error: undefined,
        items: [...ITEMS, item('more', 40)],
      });
      expect(retry()).toBeUndefined();
      expect(loadMore).toHaveBeenCalledTimes(3);
    });

    it('loads the next page of a search, not of the list behind it', () => {
      const { container, found, state } = show({ hasMore: true, items: ITEMS });
      const loadAll = vi.spyOn(state, 'loadMore').mockResolvedValue();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'chat');
      const loadMore = vi.spyOn(found(), 'loadMore').mockResolvedValue();
      publish(found(), { hasMore: true });
      scrollTo(true);
      expect(loadMore).toHaveBeenCalledTimes(1);
      expect(loadAll).not.toHaveBeenCalled();
    });

    it('offers no page again for a refresh that failed', async () => {
      const { container, state } = show({
        error: new Error('down'),
        hasMore: true,
        items: ITEMS,
      });
      vi.spyOn(state, 'loadMore').mockResolvedValue();
      await act(async () => scrollTo(true));
      expect(buttonsNamed(container, 'Retry')).toHaveLength(0);
    });

    it('loads more when every loaded row is gone, and never says there are none', () => {
      vi.useFakeTimers();
      const { container, state } = show({ hasMore: true, items: ITEMS });
      const loadMore = vi.spyOn(state, 'loadMore').mockResolvedValue();
      endInView = true;
      publish(state, { items: [] });
      expect(loadMore).toHaveBeenCalledTimes(1);
      expect(container.textContent).not.toContain('No conversations');
      act(() => vi.advanceTimersByTime(300));
      expect(placeholders(container)).toHaveLength(11);

      publish(state, {
        error: new Error('down'),
        isLoadingMore: false,
        status: 'failed',
      });
      expect(container.textContent).not.toContain('No conversations');
      expect(buttonsNamed(container, 'Retry')).toHaveLength(1);
      expect(loadMore).toHaveBeenCalledTimes(1);
    });
  });

  describe('the row menu', () => {
    it('opens the menu from the more button, reached with Right on a row, or a long press', () => {
      vi.useFakeTimers();
      const { container, onOpen } = show();
      const [pinned, today] = rows(container);
      const more = moreOf(today!);
      expect(more.getAttribute('aria-haspopup')).toBe('menu');
      expect(more.getAttribute('aria-expanded')).toBe('false');
      // Tab stops at the row alone.
      expect(more.tabIndex).toBe(-1);

      act(() => today!.focus());
      keyDown(today!, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(more);
      expect(menuOf(container)).toBeNull();
      keyDown(more, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(today);

      click(more);
      expect(more.getAttribute('aria-expanded')).toBe('true');
      expect(itemsOf(container)).toEqual(['Pin', 'Rename', 'Delete']);
      expect(document.activeElement?.textContent).toBe('Pin');
      click(more);
      expect(menuOf(container)).toBeNull();
      expect(document.activeElement).toBe(today);

      pointer(pinned!, 'pointerdown');
      act(() => vi.advanceTimersByTime(499));
      expect(menuOf(container)).toBeNull();
      act(() => vi.advanceTimersByTime(1));
      expect(itemsOf(container)).toEqual(['Unpin', 'Rename', 'Delete']);
      // The finger lifts, which some browsers make a click of.
      pointer(pinned!, 'pointerup');
      click(pinned!);
      expect(onOpen).not.toHaveBeenCalled();
      expect(menuOf(container)).not.toBeNull();
    });

    it('opens the menu from a long press of a pen, not of its side button', () => {
      vi.useFakeTimers();
      const { container } = show();
      const row = rows(container)[1]!;
      pointer(row, 'pointerdown', { button: 2, pointerType: 'pen' });
      act(() => vi.advanceTimersByTime(500));
      expect(menuOf(container)).toBeNull();
      pointer(row, 'pointerup', { button: 2, pointerType: 'pen' });

      pointer(row, 'pointerdown', { pointerType: 'pen' });
      act(() => vi.advanceTimersByTime(500));
      expect(itemsOf(container)).toEqual(['Pin', 'Rename', 'Delete']);
    });

    it('takes no press from the finger that opened the menu as it lifts', () => {
      vi.useFakeTimers();
      const { container } = show();
      const row = rows(container)[1]!;
      // Stopped, the browser makes no mouse events of it, which would take focus from the menu.
      const isStopped = () => {
        const event = new Event('touchend', {
          bubbles: true,
          cancelable: true,
        });
        act(() => row.dispatchEvent(event));
        return event.defaultPrevented;
      };
      pointer(row, 'pointerdown');
      expect(isStopped()).toBe(false);
      act(() => vi.advanceTimersByTime(500));
      expect(isStopped()).toBe(true);
    });

    it('ends a long press as the view goes', () => {
      vi.useFakeTimers();
      const removed = vi.spyOn(document, 'removeEventListener');
      const errors = vi.spyOn(console, 'error');
      const { container, unmount } = show();
      const before = vi.getTimerCount();
      pointer(rows(container)[1]!, 'pointerdown');
      expect(vi.getTimerCount()).toBe(before + 1);
      unmount();
      expect(vi.getTimerCount()).toBe(before);
      expect(removed).toHaveBeenCalledWith(
        'scroll',
        expect.any(Function),
        true,
      );
      act(() => vi.advanceTimersByTime(500));
      expect(errors).not.toHaveBeenCalled();
    });

    it('swaps Left and Right in a right-to-left page', () => {
      const state = AgentHistoryState.preview({ items: ITEMS });
      const { container } = render(
        <div style={{ direction: 'rtl' }}>
          <AgentHistoryView
            onNewChat={() => undefined}
            onOpen={() => undefined}
            state={state}
          />
        </div>,
      );
      const row = rows(container)[1]!;
      act(() => row.focus());
      keyDown(row, { key: 'ArrowRight' });
      expect(document.activeElement).toBe(row);
      keyDown(row, { key: 'ArrowLeft' });
      expect(document.activeElement).toBe(moreOf(row));
      keyDown(moreOf(row), { key: 'ArrowRight' });
      expect(document.activeElement).toBe(row);
    });

    it('opens nothing for a touch that moves, scrolls, ends or is cancelled, nor for a mouse', () => {
      vi.useFakeTimers();
      const { container } = show();
      const row = rows(container)[1]!;
      const list = container.querySelector('.str-agents__history__list')!;
      const isOpenAfter = (between: () => void, pointerType = 'touch') => {
        pointer(row, 'pointerdown', { pointerType });
        act(() => vi.advanceTimersByTime(300));
        between();
        act(() => vi.advanceTimersByTime(1000));
        return menuOf(container) !== null;
      };
      expect(
        isOpenAfter(() => pointer(row, 'pointermove', { clientY: 10 })),
      ).toBe(false);
      expect(isOpenAfter(() => scroll(list))).toBe(false);
      expect(isOpenAfter(() => pointer(row, 'pointerup'))).toBe(false);
      expect(isOpenAfter(() => pointer(row, 'pointercancel'))).toBe(false);
      expect(isOpenAfter(() => undefined, 'mouse')).toBe(false);
      // Something else that scrolls, such as a reply under way, says nothing of the finger.
      const other = document.createElement('div');
      document.body.append(other);
      expect(
        isOpenAfter(() => {
          scroll(other);
          pointer(row, 'pointermove', { clientX: 5, clientY: 5 });
        }),
      ).toBe(true);
      other.remove();
    });

    it("keeps the browser's own menu from a long press, not from a right click", () => {
      const { container } = show();
      const row = rows(container)[1]!;
      const isStopped = (pointerType: string) => {
        pointer(row, 'pointerdown', { pointerType });
        const event = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
        });
        act(() => row.dispatchEvent(event));
        pointer(row, 'pointerup', { pointerType });
        return event.defaultPrevented;
      };
      expect(isStopped('touch')).toBe(true);
      expect(isStopped('mouse')).toBe(false);
    });

    it('goes through the menu with the arrows, and Escape returns to the row', () => {
      const { container } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'chat');
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      const row = rows(container)[1]!;
      click(moreOf(row));

      const press = (key: string) => {
        keyDown(document.activeElement!, { key });
        return document.activeElement?.textContent;
      };
      expect(press('ArrowDown')).toBe('Rename');
      expect(press('End')).toBe('Delete');
      expect(press('ArrowDown')).toBe('Pin');
      expect(press('ArrowUp')).toBe('Delete');
      expect(press('Home')).toBe('Pin');
      outer.mockClear();
      press('Escape');
      expect(menuOf(container)).toBeNull();
      expect(document.activeElement).toBe(row);
      // Nothing around the view hears of it, and the search goes on.
      expect(outer).not.toHaveBeenCalled();
      expect(typedIn(container)).toBe('chat');
      document.removeEventListener('keydown', outer);
    });

    it('closes for Tab, a press outside and a scroll of the list', () => {
      const { container } = show();
      const row = rows(container)[1]!;
      const more = moreOf(row);
      const list = container.querySelector('.str-agents__history__list')!;

      click(more);
      keyDown(document.activeElement!, { key: 'Tab' });
      expect(menuOf(container)).toBeNull();
      // Where Tab then goes on from.
      expect(document.activeElement).toBe(row);

      click(more);
      pointer(menuOf(container)!, 'pointerdown', { pointerType: 'mouse' });
      expect(menuOf(container)).not.toBeNull();
      pointer(document.body, 'pointerdown', { pointerType: 'mouse' });
      expect(menuOf(container)).toBeNull();

      click(more);
      // As when a refresh changes what is above: the button is where it was.
      scroll(list);
      expect(menuOf(container)).not.toBeNull();
      vi.spyOn(more, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, -40, 24, 24),
      );
      scroll(list);
      expect(menuOf(container)).toBeNull();
    });

    it('opens under its button, and over it where the window ends', () => {
      const { container } = show();
      const more = moreOf(rows(container)[1]!);
      const at = (top: number) => {
        vi.spyOn(more, 'getBoundingClientRect').mockReturnValue(
          new DOMRect(280, top, 24, 24),
        );
        click(more);
        const menu = menuOf(container)!;
        Object.defineProperty(menu, 'offsetHeight', { value: 104 });
        Object.defineProperty(menu, 'offsetWidth', { value: 224 });
        act(() => window.dispatchEvent(new Event('resize')));
        const { left, top: placed } = menu.style;
        click(more);
        return [left, placed];
      };
      expect(at(100)).toEqual(['80px', '128px']);
      expect(at(window.innerHeight - 30)).toEqual([
        '80px',
        `${window.innerHeight - 30 - 4 - 104}px`,
      ]);
    });

    it('stays through a refresh, and closes as its row goes', () => {
      const { container, state } = show();
      click(moreOf(rows(container)[2]!));
      keyDown(document.activeElement!, { key: 'ArrowDown' });
      const inFocus = document.activeElement;
      publish(state, { items: moved('week') });
      expect(document.activeElement).toBe(inFocus);
      expect(itemsOf(container)).toEqual(['Pin', 'Rename', 'Delete']);

      publish(state, { items: ITEMS.filter(({ id }) => id !== 'week') });
      expect(menuOf(container)).toBeNull();
      expect(document.activeElement).toBe(
        container.querySelector('.str-agents__history__list'),
      );
      // Nor does it come back with the row.
      publish(state, { items: ITEMS });
      expect(menuOf(container)).toBeNull();
    });

    it('says Unpin for a pinned conversation, and follows the row it pins', () => {
      const { container, state } = show();
      const setPinned = vi.spyOn(state, 'setPinned');
      choose(container, 'week', 'Pin');
      expect(setPinned).toHaveBeenLastCalledWith('week', true);
      expect(menuOf(container)).toBeNull();
      expect(titles(container).slice(0, 2)).toEqual([
        'Chat week',
        'Chat pinned',
      ]);
      expect(document.activeElement).toBe(rows(container)[0]);

      choose(container, 'week', 'Unpin');
      expect(setPinned).toHaveBeenLastCalledWith('week', false);
      expect(document.activeElement?.textContent).toBe('Chat week');
    });
  });

  describe('the list, as focus goes to a row', () => {
    const scrolled = () => {
      const into = vi
        .spyOn(Element.prototype, 'scrollIntoView')
        .mockImplementation(() => undefined);
      return {
        into,
        /** The conversations it scrolled to. */
        to: () =>
          into.mock.contexts.map((row) => (row as HTMLElement).dataset.id),
      };
    };
    /** As for a mouse, whose focus the browser doesn't show: happy-dom always does. */
    const hideFocus = () => {
      const { matches } = Element.prototype;
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
        this: Element,
        selector: string,
      ) {
        return selector !== ':focus-visible' && matches.call(this, selector);
      });
    };

    it('scrolls to a row pinned with the keyboard, not with a mouse', () => {
      const { container } = show();
      const { into, to } = scrolled();
      choose(container, 'week', 'Pin');
      expect(document.activeElement).toBe(rows(container)[0]);
      expect(to()).toEqual(['week']);
      expect(into).toHaveBeenCalledWith({ block: 'nearest' });

      into.mockClear();
      hideFocus();
      choose(container, 'today', 'Pin');
      expect(document.activeElement?.textContent).toBe('Chat today');
      expect(into).not.toHaveBeenCalled();
    });

    it('scrolls to a renamed row that a refresh had moved', () => {
      const { container, state } = show();
      const { to } = scrolled();
      choose(container, 'week', 'Rename');
      publish(state, { items: moved('week') });
      expect(to()).toEqual([]);
      keyDown(document.activeElement!, { key: 'Enter' });
      expect(to()).toEqual(['week']);
    });

    it('scrolls to a row in focus that a refresh moves', () => {
      const { container, state } = show();
      const { to } = scrolled();
      act(() => rows(container)[2]!.focus());
      publish(state, { items: moved('week') });
      expect(to()).toEqual(['week']);
    });

    it('scrolls back to no row whose menu a scroll or a press closes', () => {
      const { container } = show();
      const { to } = scrolled();
      const more = moreOf(rows(container)[1]!);
      click(more);
      pointer(document.body, 'pointerdown', { pointerType: 'mouse' });
      click(more);
      vi.spyOn(more, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, -400, 24, 24),
      );
      scroll(container.querySelector('.str-agents__history__list')!);
      expect(menuOf(container)).toBeNull();
      expect(to()).toEqual([]);

      click(more);
      keyDown(document.activeElement!, { key: 'Escape' });
      expect(to()).toEqual(['today']);
    });

    it('scrolls the row in focus clear of the notice', async () => {
      const { container, state } = show();
      const { into, to } = scrolled();
      const answer = deferred();
      vi.spyOn(state, 'setPinned').mockReturnValueOnce(answer.promise);
      choose(container, 'old', 'Pin');
      into.mockClear();
      await act(async () => answer.resolve(false));
      expect(container.querySelector('[role="alert"]')).not.toBeNull();
      expect(to()).toEqual(['old']);
    });
  });

  describe('rename', () => {
    const rename = (container: HTMLElement, id: string) => {
      choose(container, id, 'Rename');
      return byLabel(container, 'Conversation title') as HTMLInputElement;
    };

    it('renames in place', () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename');
      const field = rename(container, 'week');
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('Chat week');
      expect([field.selectionStart, field.selectionEnd]).toEqual([9, 9]);

      typeInto(field, ' Trip ');
      keyDown(field, { key: 'Enter' });
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent).toHaveBeenLastCalledWith('week', 'Trip');
      expect(field.isConnected).toBe(false);
      expect(document.activeElement?.textContent).toBe('Trip');
      expect(rows(container)).toContain(document.activeElement);

      const again = rename(container, 'week');
      typeInto(again, 'Flight');
      act(() => again.blur());
      expect(sent).toHaveBeenCalledTimes(2);
      expect(titles(container)).toContain('Flight');
      // The person is somewhere else by then.
      expect(document.activeElement).toBe(document.body);
    });

    it('saves nothing as the field loses focus after Escape, and once after Enter', () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename');
      // Both before the field goes, which is when some browsers say it lost focus.
      const pressAndLeave = (key: string) => {
        const field = rename(container, 'week');
        typeInto(field, 'Trip');
        act(() => {
          field.dispatchEvent(
            new KeyboardEvent('keydown', { bubbles: true, key }),
          );
          field.blur();
        });
        expect(field.isConnected).toBe(false);
      };
      pressAndLeave('Escape');
      expect(sent).not.toHaveBeenCalled();
      pressAndLeave('Enter');
      expect(sent).toHaveBeenCalledTimes(1);
    });

    it('saves as a long press on another row takes its place', () => {
      vi.useFakeTimers();
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename');
      typeInto(rename(container, 'week'), 'Trip');
      pointer(rows(container)[1]!, 'pointerdown');
      act(() => vi.advanceTimersByTime(500));
      expect(sent).toHaveBeenCalledTimes(1);
      expect(titles(container)).toContain('Trip');
      expect(menuOf(container)?.contains(document.activeElement)).toBe(true);
    });

    it('restores the title with Escape, keeping it from the search and what is around', () => {
      const { container, state } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'week');
      const sent = vi.spyOn(state, 'rename');
      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      const field = rename(container, 'week');
      typeInto(field, 'Trip');
      keyDown(field, { key: 'Escape' });
      document.removeEventListener('keydown', outer);

      expect(outer).not.toHaveBeenCalled();
      expect(sent).not.toHaveBeenCalled();
      expect(typedIn(container)).toBe('week');
      expect(document.activeElement?.textContent).toBe('Chat week');
    });

    it('sends no empty or unchanged title', () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename');
      for (const typed of ['  ', 'Chat week', 'Chat week ']) {
        const field = rename(container, 'week');
        typeInto(field, typed);
        keyDown(field, { key: 'Enter' });
        expect(titles(container)).toContain('Chat week');
      }
      const untitled = rename(container, 'old');
      expect(untitled.value).toBe('');
      expect(untitled.placeholder).toBe('New conversation');
      keyDown(untitled, { key: 'Enter' });
      expect(sent).not.toHaveBeenCalled();
      expect(container.querySelector('[role="alert"]')).toBeNull();
    });

    it('leaves the keys of an input method alone', () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename');
      const field = rename(container, 'week');
      typeInto(field, '旅行');
      keyDown(field, { isComposing: true, key: 'Enter' });
      keyDown(field, { isComposing: true, key: 'Escape' });
      // Safari's, sent once the composition is over.
      keyDown(field, { key: 'Enter', keyCode: 229 });
      expect(document.activeElement).toBe(field);
      expect(sent).not.toHaveBeenCalled();

      keyDown(field, { key: 'Enter', keyCode: 13 });
      expect(sent).toHaveBeenCalledWith('week', '旅行');
    });

    it('keeps what is typed, and the cursor, through a refresh', () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'rename').mockResolvedValue(true);
      const field = rename(container, 'week');
      typeInto(field, 'Trip');
      field.setSelectionRange(2, 2);
      publish(state, {
        items: moved('week').map((each) =>
          each.id === 'week' ? { ...each, title: 'Named by the agent' } : each,
        ),
      });
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('Trip');
      expect(field.selectionStart).toBe(2);

      keyDown(field, { key: 'Enter' });
      expect(sent).toHaveBeenCalledWith('week', 'Trip');
      // It goes where the refresh had it, focus with it.
      expect(document.activeElement?.textContent).toBe('Named by the agent');
      expect(
        document.activeElement?.closest('section')?.querySelector('h3')
          ?.textContent,
      ).toBe('Today');
    });
  });

  describe('delete', () => {
    const ask = (container: HTMLElement, id: string) => {
      choose(container, id, 'Delete');
      return container.querySelector('dialog')!;
    };
    const confirm = (dialog: Element) =>
      act(async () => buttonsNamed(dialog, 'Delete')[0]!.click());

    it('asks before deleting, on Cancel first', async () => {
      const { container, state } = show();
      const sent = vi.spyOn(state, 'delete');
      let dialog = ask(container, 'week');
      expect(dialog.open).toBe(true);
      expect(dialog.textContent).toContain('Delete conversation?');
      expect(dialog.textContent).toContain(
        "'Chat week' will be deleted for good.",
      );
      expect(document.activeElement).toBe(buttonsNamed(dialog, 'Cancel')[0]);
      click(buttonsNamed(dialog, 'Cancel')[0]!);
      expect(container.querySelector('dialog')).toBeNull();
      expect(document.activeElement?.textContent).toBe('Chat week');

      const outer = vi.fn();
      document.addEventListener('keydown', outer);
      dialog = ask(container, 'week');
      keyDown(document.activeElement!, { key: 'Escape' });
      document.removeEventListener('keydown', outer);
      expect(outer).not.toHaveBeenCalled();
      expect(container.querySelector('dialog')).toBeNull();
      expect(document.activeElement?.textContent).toBe('Chat week');

      // The browser's own way out, such as Android's back.
      dialog = ask(container, 'week');
      act(() => dialog.dispatchEvent(new Event('cancel')));
      expect(container.querySelector('dialog')).toBeNull();
      expect(sent).not.toHaveBeenCalled();

      dialog = ask(container, 'old');
      expect(dialog.textContent).toContain("'New conversation' will be");
      await confirm(dialog);
      expect(sent).toHaveBeenCalledTimes(1);
      expect(sent).toHaveBeenCalledWith('old');
    });

    it('goes to a neighbouring row after, else to New chat', async () => {
      const { container } = show();
      await confirm(ask(container, 'week'));
      expect(document.activeElement?.textContent).toBe('New conversation');
      await confirm(ask(container, 'old'));
      expect(document.activeElement?.textContent).toBe('Chat today');
      await confirm(ask(container, 'today'));
      await confirm(ask(container, 'pinned'));
      expect(document.activeElement).toBe(
        buttonsNamed(container, 'New chat')[0],
      );
    });

    it('stays up through a refresh, that of its own row included', () => {
      const { container, state } = show();
      const dialog = ask(container, 'week');
      publish(state, { items: moved('week') });
      publish(state, { items: ITEMS.filter(({ id }) => id !== 'week') });
      expect(container.querySelector('dialog')).toBe(dialog);
      expect(dialog.textContent).toContain("'Chat week'");
      expect(document.activeElement?.textContent).toBe('Cancel');
    });

    it("deletes nothing of another agent's history that takes the place of this one", () => {
      const view = (state: AgentHistoryState) => (
        <AgentHistoryView
          onNewChat={() => undefined}
          onOpen={() => undefined}
          state={state}
        />
      );
      const { container, rerender } = render(
        view(AgentHistoryState.preview({ items: ITEMS })),
      );
      ask(container, 'week');
      rerender(view(AgentHistoryState.preview({ items: ITEMS })));
      expect(container.querySelector('dialog')).toBeNull();
    });

    it('starts a new chat when the open conversation is deleted', async () => {
      const { container, onNewChat, state } = show(undefined, 'week');
      await confirm(ask(container, 'today'));
      expect(onNewChat).not.toHaveBeenCalled();

      const answer = deferred();
      vi.spyOn(state, 'delete').mockReturnValueOnce(answer.promise);
      await confirm(ask(container, 'week'));
      // Not before the server has made it.
      expect(onNewChat).not.toHaveBeenCalled();
      await act(async () => answer.resolve(true));
      expect(onNewChat).toHaveBeenCalledTimes(1);
    });

    it('starts no new chat once the view has gone', async () => {
      const errors = vi.spyOn(console, 'error');
      const { container, onNewChat, state, unmount } = show(undefined, 'week');
      const answer = deferred();
      vi.spyOn(state, 'delete').mockReturnValueOnce(answer.promise);
      await confirm(ask(container, 'week'));
      unmount();
      await act(async () => answer.resolve(true));
      expect(onNewChat).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
    });

    it('stays where the person is after a refused delete, or once they opened another', async () => {
      const { container, onNewChat, select, state } = show(undefined, 'week');
      vi.spyOn(state, 'delete').mockResolvedValueOnce(false);
      await confirm(ask(container, 'week'));
      expect(onNewChat).not.toHaveBeenCalled();

      const answer = deferred();
      vi.spyOn(state, 'delete').mockReturnValueOnce(answer.promise);
      await confirm(ask(container, 'week'));
      select('today');
      await act(async () => answer.resolve(true));
      expect(onNewChat).not.toHaveBeenCalled();
    });
  });

  describe('a refused change', () => {
    const notice = (container: HTMLElement) =>
      container.querySelector('[role="alert"]')?.textContent;

    it('says so when a change is refused, until the next one or for 5 seconds', async () => {
      vi.useFakeTimers();
      const { container, state } = show();
      const setPinned = vi.spyOn(state, 'setPinned').mockResolvedValue(false);
      const pin = () => {
        choose(container, 'week', 'Pin');
        // The answer.
        return act(async () => undefined);
      };
      await pin();
      expect(notice(container)).toBe("Couldn't save that change");
      act(() => vi.advanceTimersByTime(4999));
      expect(notice(container)).toBeDefined();
      act(() => vi.advanceTimersByTime(1));
      expect(notice(container)).toBeUndefined();

      await pin();
      expect(notice(container)).toBeDefined();
      const answer = deferred();
      setPinned.mockReturnValueOnce(answer.promise);
      await pin();
      expect(notice(container)).toBeUndefined();
      await act(async () => answer.resolve(true));
      expect(notice(container)).toBeUndefined();
    });

    it('says so for a rename and a delete too', async () => {
      const { container, state } = show();
      vi.spyOn(state, 'rename').mockResolvedValue(false);
      vi.spyOn(state, 'delete').mockResolvedValue(false);
      choose(container, 'week', 'Rename');
      const field = byLabel(container, 'Conversation title');
      typeInto(field as HTMLInputElement, 'Trip');
      await act(async () => field.blur());
      expect(notice(container)).toBe("Couldn't save that change");

      choose(container, 'week', 'Delete');
      const dialog = container.querySelector('dialog')!;
      await act(async () => buttonsNamed(dialog, 'Delete')[0]!.click());
      expect(notice(container)).toBe("Couldn't save that change");
    });
  });
});
