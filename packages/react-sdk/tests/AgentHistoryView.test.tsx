import {
  type AgentHistoryItem,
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
  const onOpen = vi.fn();
  const onNewChat = vi.fn();
  const view = (selected = selectedId) => (
    <AgentHistoryView
      onNewChat={onNewChat}
      onOpen={onOpen}
      selectedId={selected}
      state={state}
    />
  );
  const { container, rerender } = render(view());
  return {
    container,
    onNewChat,
    onOpen,
    select: (id: string) => rerender(view(id)),
    state,
  };
};

const publish = (
  state: AgentHistoryState,
  value: Partial<AgentHistoryStateValue>,
) => act(() => state.state.partialNext(value));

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

afterEach(() => {
  vi.useRealTimers();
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
      expect(state.state.getLatestValue().search).toBe('week');
      expect(titles(container)).toEqual(['Chat week']);
      keyDown(field, { key: 'ArrowDown' });
      expect(document.activeElement?.textContent).toBe('Chat week');

      act(() => field.focus());
      keyDown(field, { key: 'Escape' });
      expect(state.state.getLatestValue().search).toBe('');
      expect(container.querySelector('input')).toBeNull();
      expect(document.activeElement).toBe(byLabel(container, 'Search'));

      typeInto(openSearch(container), 'week');
      click(buttonsNamed(container, 'Cancel')[0]!);
      expect(titles(container)).toHaveLength(4);
      expect(document.activeElement).toBe(byLabel(container, 'Search'));
    });

    it('cancels with Escape from a result too', () => {
      const { container, state } = show();
      const field = openSearch(container);
      typeInto(field, 'week');
      keyDown(field, { key: 'ArrowDown' });
      keyDown(document.activeElement!, { key: 'Escape' });

      expect(state.state.getLatestValue().search).toBe('');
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
      const { container, state } = show();
      const field = openSearch(container);
      expect(queryByLabel(container, 'Clear search')).toBeUndefined();

      typeInto(field, 'week');
      click(byLabel(container, 'Clear search'));
      expect(state.state.getLatestValue().search).toBe('');
      expect(document.activeElement).toBe(field);
    });

    it('leaves the keys of an input method alone', () => {
      const { container, state } = show();
      const field = openSearch(container);
      typeInto(field, 'week');
      keyDown(field, { isComposing: true, key: 'ArrowDown' });
      keyDown(field, { isComposing: true, key: 'Escape' });

      expect(document.activeElement).toBe(field);
      expect(state.state.getLatestValue().search).toBe('week');
    });

    it('shows the field for a search made before it, without taking focus', () => {
      const { container } = show({
        items: ITEMS,
        search: 'chat',
        searched: 'chat',
      });
      expect(container.querySelector('input')?.value).toBe('chat');
      expect(document.activeElement).toBe(document.body);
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
      const { container, state } = show();
      publish(state, { search: 'refund' });
      expect(titles(container)).toHaveLength(4);
      expect(container.textContent).not.toContain('No conversations found');

      publish(state, { items: [], searched: 'refund' });
      expect(container.textContent).toContain('No conversations found');

      publish(state, { search: 'refunds' });
      expect(container.textContent).not.toContain('No conversations');
    });

    it('says there are none for a blank search, not no results', () => {
      const { container } = show({ items: [], search: ' ', searched: ' ' });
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
      const { container, state } = show();
      publish(state, {
        error: new Error('down'),
        search: 'refund',
        status: 'failed',
      });
      expect(titles(container)).toEqual([]);
      expect(buttonsNamed(container, 'Retry')).toHaveLength(1);

      publish(state, { status: 'loading' });
      act(() => vi.advanceTimersByTime(300));
      expect(titles(container)).toEqual([]);
      expect(placeholders(container)).toHaveLength(11);

      publish(state, {
        error: undefined,
        items: [item('refund', 1)],
        searched: 'refund',
        status: 'ready',
      });
      expect(titles(container)).toEqual(['Chat refund']);
    });

    it('gives no focus back to a row that a failed search took away', () => {
      const { container, state } = show();
      act(() => rows(container)[2]!.focus());
      publish(state, { search: 'refund', status: 'failed' });
      expect(rows(container)).toHaveLength(0);

      publish(state, { items: [...ITEMS], search: '', status: 'ready' });
      expect(rows(container)).toHaveLength(4);
      expect(document.activeElement).toBe(document.body);
    });

    it("says there are none after a refused change's error", () => {
      const { container } = show({ error: new Error('refused'), items: [] });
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
});
