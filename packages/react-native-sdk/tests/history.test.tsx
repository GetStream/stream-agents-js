import {
  type AgentHistoryItem,
  type AgentHistoryList,
  type AgentHistoryListValue,
  AgentHistoryState,
  type AgentHistoryStateValue,
} from '@stream-io/stream-agents';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, BackHandler, FlatList, Text, View } from 'react-native';

import {
  AgentHistoryMenuButton,
  AgentHistoryToggle,
  AgentHistoryView,
} from '../src/index';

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

const publish = (
  { state }: AgentHistoryState | AgentHistoryList,
  value: Partial<AgentHistoryStateValue & AgentHistoryListValue>,
) =>
  act(() =>
    (state as { partialNext: (value: object) => void }).partialNext(value),
  );

const show = (
  value: Partial<AgentHistoryStateValue> = { items: ITEMS },
  selectedId?: string,
) => {
  const state = AgentHistoryState.preview(value);
  const makeList = jest.spyOn(state, 'createList');
  const onOpen = jest.fn();
  const onNewChat = jest.fn();
  const view = (list?: AgentHistoryList) => (
    <AgentHistoryView
      footer={<Text>Lina Park</Text>}
      list={list}
      onNewChat={onNewChat}
      onOpen={onOpen}
      selectedId={selectedId}
      state={state}
    />
  );
  const { rerender } = render(view());
  return {
    /** The list the view searches with. */
    found: () => makeList.mock.results.at(-1)!.value as AgentHistoryList,
    onNewChat,
    onOpen,
    showList: (list: AgentHistoryList | undefined) => rerender(view(list)),
    state,
  };
};

const field = () => screen.getByLabelText('Search');
const search = (text: string) => fireEvent.changeText(field(), text);
/** Every line of the list, in order: the groups' titles and the rows. */
const lines = () =>
  screen
    .UNSAFE_getByType(FlatList)
    .props.data.map((line: { key: string }) => line.key);
const reachEnd = () =>
  act(async () => {
    screen.UNSAFE_getByType(FlatList).props.onEndReached();
  });
/** A press, and what follows it. What the press returns isn't waited for. */
const press = (on: ReturnType<typeof screen.getByText>) =>
  act(async () => {
    fireEvent.press(on);
  });
const row = (title: string) => screen.getByRole('button', { name: title });

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('AgentHistoryView', () => {
  it('shows the groups in order, with the open conversation marked', () => {
    show(undefined, 'week');
    expect(lines()).toEqual([
      'pinned',
      'pinned',
      'today',
      'today',
      'previous7Days',
      'week',
      'earlier',
      'old',
    ]);
    expect(row('Chat week').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(row('Chat today').props.accessibilityState).toEqual({
      selected: false,
    });
    expect(row('New conversation')).toBeTruthy();
    expect(screen.getByText('Lina Park')).toBeTruthy();
  });

  it('opens a conversation and starts a new chat', () => {
    const { onNewChat, onOpen } = show();
    fireEvent.press(row('Chat today'));
    expect(onOpen).toHaveBeenCalledWith(ITEMS[0]);
    fireEvent.press(screen.getByLabelText('New chat'));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });

  it('searches as one types, keeping the rows until the first answer', () => {
    const { found } = show();
    search('copy');
    publish(found(), { isSearching: true, status: 'loading' });
    expect(row('Chat today')).toBeTruthy();
    publish(found(), {
      isSearching: false,
      items: [item('copy', 0)],
      query: 'copy',
      status: 'ready',
    });
    expect(lines()).toEqual(['today', 'copy']);
    fireEvent.press(screen.getByLabelText('Clear search'));
    expect(lines()).toHaveLength(8);
    expect(screen.queryByLabelText('Clear search')).toBeNull();
  });

  it('says so when a search finds nothing', () => {
    const { found } = show();
    search('invoice');
    publish(found(), {
      isSearching: false,
      items: [],
      query: 'invoice',
      status: 'ready',
    });
    expect(screen.getByText('No conversations found')).toBeTruthy();
    expect(
      screen.getByText('Try another word or check the spelling'),
    ).toBeTruthy();
  });

  it("empties the search with Android's Back, and leaves an empty one to the drawer", () => {
    const heard: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    jest
      .spyOn(BackHandler, 'addEventListener')
      .mockImplementation((_, listener) => {
        heard.push(listener);
        return { remove: () => heard.splice(heard.indexOf(listener), 1) };
      });
    show();
    fireEvent(field(), 'focus');
    expect(heard).toHaveLength(0);
    search('copy');
    expect(heard).toHaveLength(1);
    let handled: boolean | null | undefined;
    act(() => {
      handled = heard[0]!({} as never);
    });
    expect(handled).toBe(true);
    expect(field().props.value).toBe('');
    expect(heard).toHaveLength(0);
  });

  it('says there are no conversations, with nothing to search', () => {
    show({ items: [] });
    expect(screen.getByText('No conversations yet')).toBeTruthy();
    expect(field().props.editable).toBe(false);
  });

  it('shows placeholders only once loading took 300ms', () => {
    const { onNewChat } = show({ status: 'loading' });
    const placeholders = () =>
      screen.queryAllByTestId('ai-history-placeholder', {
        includeHiddenElements: true,
      });
    act(() => jest.advanceTimersByTime(299));
    expect(placeholders()).toHaveLength(0);
    act(() => jest.advanceTimersByTime(1));
    expect(placeholders().length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText('New chat'));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });

  it('reads the conversations again after a failure', () => {
    const { state } = show({ status: 'failed' });
    const reload = jest.spyOn(state, 'reload').mockResolvedValue();
    expect(screen.getByText("Couldn't load conversations")).toBeTruthy();
    fireEvent.press(screen.getByText('Retry'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('loads more at the end, and asks for a failed page only when told to', async () => {
    const { state } = show({ hasMore: true, items: ITEMS });
    const loadMore = jest
      .spyOn(state, 'loadMore')
      .mockImplementation(async () =>
        state.state.partialNext({ error: new Error('offline') }),
      );
    await reachEnd();
    expect(loadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Retry')).toBeTruthy();
    await reachEnd();
    expect(loadMore).toHaveBeenCalledTimes(1);
    await press(screen.getByText('Retry'));
    expect(loadMore).toHaveBeenCalledTimes(2);
  });

  it('loads the next page once every loaded conversation is gone', () => {
    const { state } = show({ hasMore: true, items: ITEMS });
    const loadMore = jest.spyOn(state, 'loadMore').mockResolvedValue();
    publish(state, { items: [] });
    expect(loadMore).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('No conversations yet')).toBeNull();
  });

  it('shows a given list in place of every conversation, and those while it is idle', () => {
    const { showList, state } = show();
    const list = state.createList({ filter: { pinned: true } } as never);
    showList(list);
    expect(lines()).toHaveLength(8);
    publish(list, { items: [ITEMS[3]!], status: 'ready' });
    expect(lines()).toEqual(['pinned', 'pinned']);
    publish(list, { query: 'chat' });
    expect(screen.queryByLabelText('Search')).toBeNull();
  });
});

describe('AgentHistoryToggle', () => {
  it('opens the sidebar', () => {
    const onPress = jest.fn();
    render(<AgentHistoryToggle onPress={onPress} />);
    fireEvent.press(screen.getByLabelText('Open sidebar'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('AgentHistoryMenuButton', () => {
  const button = (open: AgentHistoryItem | undefined = ITEMS[0]) => {
    const state = AgentHistoryState.preview({ items: ITEMS });
    const changes = {
      delete: jest.spyOn(state, 'delete').mockResolvedValue(true),
      rename: jest.spyOn(state, 'rename').mockResolvedValue(true),
      setPinned: jest.spyOn(state, 'setPinned').mockResolvedValue(true),
    };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onNewChat = jest.fn();
    const view = (shown: AgentHistoryItem | undefined) => (
      <AgentHistoryMenuButton
        item={shown}
        onNewChat={onNewChat}
        state={state}
      />
    );
    const { rerender } = render(view(open));
    return {
      alert,
      ...changes,
      onNewChat,
      open: (shown: AgentHistoryItem | undefined) => rerender(view(shown)),
    };
  };
  const openMenu = () => {
    const more = screen.getByLabelText('More options');
    const host = screen
      .UNSAFE_getAllByType(View)
      .find(({ props }) => props.accessibilityLabel === 'More options');
    const measure = (
      done: (x: number, y: number, w: number, h: number) => void,
    ) => done(300, 50, 48, 48);
    if (host?.instance) {
      host.instance.measureInWindow = measure;
    }
    fireEvent.press(more);
  };
  const choose = async (label: string) => {
    openMenu();
    await press(screen.getByText(label));
  };

  it('shows nothing for a new conversation', () => {
    render(
      <AgentHistoryMenuButton
        item={undefined}
        onNewChat={jest.fn()}
        state={AgentHistoryState.preview({ items: ITEMS })}
      />,
    );
    expect(screen.queryByLabelText('More options')).toBeNull();
  });

  it('pins, and unpins what is pinned', async () => {
    const { open, setPinned } = button();
    await choose('Pin');
    expect(setPinned).toHaveBeenLastCalledWith('today', true);
    expect(screen.queryByText('Rename')).toBeNull();
    open(ITEMS[3]);
    await choose('Unpin');
    expect(setPinned).toHaveBeenLastCalledWith('pinned', false);
  });

  it('renames, trimming, with Save or the keyboard', async () => {
    const { rename } = button();
    const title = () => screen.getByLabelText('Conversation title');
    await choose('Rename');
    expect(title().props.value).toBe('Chat today');
    fireEvent.changeText(title(), '  Paywall copy ');
    fireEvent.press(screen.getByText('Save'));
    expect(rename).toHaveBeenLastCalledWith('today', 'Paywall copy');
    await choose('Rename');
    // In one go, as when the last letter is typed right before the keyboard's done.
    const { onChangeText, onSubmitEditing } = title().props;
    act(() => {
      onChangeText('Icons');
      onSubmitEditing();
    });
    expect(rename).toHaveBeenLastCalledWith('today', 'Icons');
  });

  it('saves no empty, unchanged or cancelled title', async () => {
    const { rename } = button();
    const title = () => screen.getByLabelText('Conversation title');
    await choose('Rename');
    fireEvent.changeText(title(), '   ');
    fireEvent.press(screen.getByText('Save'));
    await choose('Rename');
    fireEvent.press(screen.getByText('Save'));
    await choose('Rename');
    fireEvent.changeText(title(), 'Another');
    fireEvent.press(screen.getByText('Cancel'));
    expect(rename).not.toHaveBeenCalled();
    expect(screen.queryByText('Save')).toBeNull();
  });

  it('asks before deleting, then starts a new chat', async () => {
    const { delete: remove, onNewChat } = button();
    await choose('Delete');
    expect(
      screen.getByText("'Chat today' will be deleted for good."),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Cancel'));
    expect(remove).not.toHaveBeenCalled();
    await choose('Delete');
    await press(screen.getByText('Delete'));
    expect(remove).toHaveBeenCalledWith('today');
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });

  it('stays after a refused delete, saying so, or once another conversation is open', async () => {
    const { alert, delete: remove, onNewChat, open } = button();
    remove.mockResolvedValueOnce(false);
    await choose('Delete');
    await press(screen.getByText('Delete'));
    expect(alert).toHaveBeenCalledWith("Couldn't save that change");
    let answer: (isMade: boolean) => void = () => undefined;
    remove.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        answer = resolve;
      }),
    );
    await choose('Delete');
    await press(screen.getByText('Delete'));
    open(ITEMS[1]);
    await act(async () => {
      answer(true);
    });
    expect(onNewChat).not.toHaveBeenCalled();
  });

  it('closes with a press outside, and as another conversation opens', async () => {
    const { open } = button();
    openMenu();
    fireEvent.press(screen.getByTestId('ai-history-menu-backdrop'));
    expect(screen.queryByText('Rename')).toBeNull();
    openMenu();
    open(ITEMS[1]);
    expect(screen.queryByText('Rename')).toBeNull();
  });
});
