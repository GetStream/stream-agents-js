import { AgentHistoryState } from '@stream-io/stream-agents';
import {
  act,
  type ReactNode,
  startTransition,
  StrictMode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AgentHistoryLayout,
  type AgentHistoryLayoutProps,
  AgentHistoryToggle,
  AgentHistoryView,
  useAgentHistoryLayout,
} from '../src/index.js';
import {
  buttonsNamed,
  byLabel,
  click,
  keyDown,
  queryByLabel,
  render,
  typeInto,
} from './render.js';

let width = 1440;
let observers = new Set<() => void>();
/** Gives the layout another width, as a window that is resized does. */
const resize = (to: number) =>
  act(() => {
    width = to;
    observers.forEach((notify) => notify());
  });

beforeEach(() => {
  width = 1440;
  observers = new Set();
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
    () => width,
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      readonly #notify: () => void;
      constructor(onResize: () => void) {
        this.#notify = onResize;
      }
      observe(element: Element) {
        if (element.matches('.str-agents__history-layout')) {
          observers.add(this.#notify);
        }
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.#notify);
      }
    },
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Layout = ReturnType<typeof useAgentHistoryLayout>;

/** The app inside the layout: its header, a composer, and how often it mounted and rendered. */
const App = ({
  onMount,
  onRender,
  seen,
}: {
  onMount: () => void;
  onRender: () => void;
  seen: (layout: Layout) => void;
}) => {
  useEffect(onMount, [onMount]);
  onRender();
  return (
    <>
      <header>
        <AgentHistoryToggle className="app-toggle" />
      </header>
      <textarea />
      <Reader seen={seen} />
    </>
  );
};
const Reader = ({ seen }: { seen: (layout: Layout) => void }) => {
  seen(useAgentHistoryLayout());
  return null;
};

const show = (
  props: Partial<AgentHistoryLayoutProps> = {},
  around: (ui: ReactNode) => ReactNode = (ui) => ui,
) => {
  const onMount = vi.fn();
  const onRender = vi.fn();
  const onNewChat = vi.fn();
  const onOpen = vi.fn();
  const onOpenChange = vi.fn();
  const layouts: Layout[] = [];
  const state = AgentHistoryState.preview({
    items: ['one', 'two'].map((id) => ({
      id,
      isPinned: false,
      lastActiveAt: new Date(),
      title: `Chat ${id}`,
    })),
  });
  const { container, unmount } = render(
    around(
      <AgentHistoryLayout
        onOpenChange={onOpenChange}
        sidebar={
          <AgentHistoryView
            onNewChat={onNewChat}
            onOpen={onOpen}
            selectedId="one"
            state={state}
          />
        }
        {...props}
      >
        {props.children ?? (
          <App
            onMount={onMount}
            onRender={onRender}
            seen={(layout) => layouts.push(layout)}
          />
        )}
      </AgentHistoryLayout>,
    ),
  );
  const find = (name: string) =>
    container.querySelector<HTMLElement>(
      `.str-agents__history-layout__${name}`,
    )!;
  return {
    composer: container.querySelector('textarea')!,
    container,
    content: find('content'),
    /** What `useAgentHistoryLayout` gives the app now. */
    layout: () => layouts.at(-1)!,
    layouts,
    onMount,
    onNewChat,
    onOpen,
    onOpenChange,
    onRender,
    scrim: find('scrim'),
    sidebar: find('sidebar'),
    state,
    unmount,
  };
};

const isInert = (element: Element) => element.hasAttribute('inert');
const toggleOf = (container: HTMLElement) =>
  queryByLabel(container, 'Open sidebar');
const closeOf = (container: HTMLElement) => byLabel(container, 'Close sidebar');
const rowOf = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(
    `.str-agents__history__open[data-id="${id}"]`,
  )!;
/** A narrow layout with its sidebar open. */
const showOverlay = (props?: Partial<AgentHistoryLayoutProps>) => {
  width = 800;
  const shown = show(props);
  click(toggleOf(shown.container)!);
  expect(shown.layout()).toMatchObject({ isOpen: true, isOverlay: true });
  shown.onOpenChange.mockClear();
  return shown;
};

describe('AgentHistoryLayout', () => {
  describe('open or closed', () => {
    it('starts as defaultOpen says when wide, and closed when narrow', () => {
      width = 1024;
      expect(show().layout()).toMatchObject({ isOpen: true, isOverlay: false });
      expect(show({ defaultOpen: false }).layout()).toMatchObject({
        isOpen: false,
        isOverlay: false,
      });

      width = 1023;
      for (const defaultOpen of [true, false]) {
        const { container, layout, onOpenChange } = show({ defaultOpen });
        expect(layout()).toMatchObject({ isOpen: false, isOverlay: true });
        expect(toggleOf(container)).toBeDefined();
        expect(onOpenChange).not.toHaveBeenCalled();
      }
    });

    it('is wide without a ResizeObserver, and keeps what it was while it has no width', () => {
      width = 0;
      const { layout } = show();
      expect(layout()?.isOverlay).toBe(false);
      resize(800);
      resize(0);
      expect(layout()?.isOverlay).toBe(true);

      vi.stubGlobal('ResizeObserver', undefined);
      width = 800;
      expect(show().layout()).toMatchObject({ isOpen: true, isOverlay: false });
    });

    it('tells the app of each change', () => {
      const { container, layout, onOpenChange } = show();
      click(closeOf(container));
      expect(onOpenChange.mock.calls).toEqual([[false, { isOverlay: false }]]);
      act(() => layout()!.toggle());
      expect(onOpenChange).toHaveBeenLastCalledWith(true, { isOverlay: false });

      onOpenChange.mockClear();
      resize(1023);
      expect(layout()?.isOpen).toBe(false);
      resize(1024);
      expect(layout()?.isOpen).toBe(true);
      expect(onOpenChange).not.toHaveBeenCalled();

      resize(1023);
      click(toggleOf(container)!);
      expect(onOpenChange.mock.calls).toEqual([[true, { isOverlay: true }]]);
    });

    it('tells of a change once in Strict Mode, and of two at once in order', () => {
      const { container, layout, onOpenChange } = show({}, (ui) => (
        <StrictMode>{ui}</StrictMode>
      ));
      click(closeOf(container));
      expect(onOpenChange).toHaveBeenCalledTimes(1);

      onOpenChange.mockClear();
      act(() => {
        layout()!.toggle();
        layout()!.toggle();
      });
      expect(onOpenChange.mock.calls.map(([open]) => open)).toEqual([
        true,
        false,
      ]);
      expect(layout()?.isOpen).toBe(false);
    });

    it('restores what the wide one was, and starts closed each time it gets narrow', () => {
      const { container, layout } = show();
      resize(800);
      click(toggleOf(container)!);
      resize(700);
      expect(layout()).toMatchObject({ isOpen: true, isOverlay: true });
      resize(1440);
      expect(layout()).toMatchObject({ isOpen: true, isOverlay: false });
      resize(800);
      expect(layout()?.isOpen).toBe(false);

      resize(1440);
      click(closeOf(container));
      resize(800);
      click(toggleOf(container)!);
      resize(1440);
      expect(layout()?.isOpen).toBe(false);
    });

    it('slides only as it is opened or closed, not at first nor as it changes with its width', () => {
      const { container } = show();
      const root = container.querySelector<HTMLElement>(
        '.str-agents__history-layout',
      )!;
      const slides = () => root.dataset.slides !== undefined;
      expect(slides()).toBe(false);
      click(closeOf(container));
      expect(slides()).toBe(true);
      resize(800);
      expect(slides()).toBe(false);
      click(toggleOf(container)!);
      expect(slides()).toBe(true);
      resize(1440);
      expect(slides()).toBe(false);
    });

    it('keeps its children mounted, rendering them no more, and toggle the same', () => {
      const { container, layout, layouts, onMount, onRender } = show();
      const renders = onRender.mock.calls.length;
      click(closeOf(container));
      click(toggleOf(container)!);
      resize(800);
      act(() => layout()!.toggle());
      resize(1440);

      expect(onMount).toHaveBeenCalledTimes(1);
      expect(onRender).toHaveBeenCalledTimes(renders);
      expect(new Set(layouts.map((each) => each?.toggle)).size).toBe(1);
    });

    it('has no shortcut and stores nothing', () => {
      localStorage.clear();
      const { composer, container, layout, onOpenChange } = show();
      for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
        keyDown(composer, { key: '.', ...modifier });
        keyDown(closeOf(container), { key: '.', ...modifier });
      }
      expect(onOpenChange).not.toHaveBeenCalled();

      act(() => layout()!.toggle());
      expect(localStorage).toHaveLength(0);
    });
  });

  describe('the overlay', () => {
    it('closes on the scrim, Escape, opening and starting a conversation', () => {
      const ways: ((shown: ReturnType<typeof show>) => void)[] = [
        ({ scrim }) => click(scrim),
        ({ container }) => keyDown(closeOf(container), { key: 'Escape' }),
        ({ container }) => click(rowOf(container, 'two')),
        ({ container }) => click(buttonsNamed(container, 'New chat')[0]!),
        ({ container }) => click(closeOf(container)),
      ];
      for (const close of ways) {
        const shown = showOverlay();
        close(shown);
        expect(shown.layout()?.isOpen).toBe(false);
        expect(shown.onOpenChange.mock.calls).toEqual([
          [false, { isOverlay: true }],
        ]);
        expect(document.activeElement).toBe(toggleOf(shown.container));
        shown.unmount();
      }
    });

    it('closes on the conversation already open, without opening it again', () => {
      const { container, layout, onOpen } = showOverlay();
      click(rowOf(container, 'one'));
      expect(onOpen).not.toHaveBeenCalled();
      expect(layout()?.isOpen).toBe(false);
      expect(document.activeElement).toBe(toggleOf(container));
    });

    it('stays open for those when wide, all but its close button', () => {
      const { container, layout, onNewChat, onOpen, scrim } = show();
      click(scrim);
      act(() => closeOf(container).focus());
      keyDown(closeOf(container), { key: 'Escape' });
      click(rowOf(container, 'two'));
      click(buttonsNamed(container, 'New chat')[0]!);

      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onNewChat).toHaveBeenCalledTimes(1);
      expect(layout()?.isOpen).toBe(true);
    });

    it('keeps focus inside', () => {
      const { composer, container, content, sidebar } = showOverlay();
      expect(isInert(content)).toBe(true);
      expect(isInert(sidebar)).toBe(false);
      expect(document.activeElement).toBe(closeOf(container));
      act(() => composer.focus());
      expect(document.activeElement).toBe(closeOf(container));

      click(closeOf(container));
      expect(isInert(content)).toBe(false);
    });

    it('closes one thing at a time on Escape', async () => {
      const { container, layout, state } = showOverlay();
      vi.spyOn(state, 'rename').mockResolvedValue(true);
      const escape = () => keyDown(document.activeElement!, { key: 'Escape' });
      const openMenu = () => click(byLabel(container, 'More options'));
      const choose = (label: string) => {
        openMenu();
        const menu = container.querySelector('[role="menu"]')!;
        click(buttonsNamed(menu, label)[0]!);
      };

      openMenu();
      escape();
      expect(container.querySelector('[role="menu"]')).toBeNull();
      expect(layout()?.isOpen).toBe(true);

      choose('Rename');
      escape();
      expect(container.querySelector('input')).toBeNull();
      expect(layout()?.isOpen).toBe(true);

      choose('Delete');
      escape();
      expect(container.querySelector('dialog')).toBeNull();
      expect(layout()?.isOpen).toBe(true);

      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'two');
      escape();
      expect(container.querySelector('input')).toBeNull();
      expect(layout()?.isOpen).toBe(true);

      escape();
      expect(layout()?.isOpen).toBe(false);
    });

    it('leaves the Escape of an input method alone', () => {
      const { container, layout } = showOverlay();
      click(byLabel(container, 'Search'));
      const field = container.querySelector('input')!;
      keyDown(field, { isComposing: true, key: 'Escape' });
      expect(layout()?.isOpen).toBe(true);

      // Safari's, sent once the composition is over.
      click(buttonsNamed(container, 'Cancel')[0]!);
      keyDown(closeOf(container), { key: 'Escape', keyCode: 229 });
      expect(layout()?.isOpen).toBe(true);
    });

    it('stays open when the conversation on screen is deleted', async () => {
      const { container, layout, onNewChat, state } = showOverlay();
      vi.spyOn(state, 'delete').mockResolvedValue(true);
      click(byLabel(rowOf(container, 'one').closest('li')!, 'More options'));
      click(
        buttonsNamed(container.querySelector('[role="menu"]')!, 'Delete')[0]!,
      );
      await act(async () =>
        click(buttonsNamed(container.querySelector('dialog')!, 'Delete')[0]!),
      );

      expect(onNewChat).toHaveBeenCalledTimes(1);
      expect(layout()?.isOpen).toBe(true);
    });

    it('takes focus itself with a sidebar that has no close button', () => {
      width = 800;
      const { container, layout, sidebar } = show({ sidebar: <p>Mine</p> });
      act(() => layout()!.toggle());
      expect(document.activeElement).toBe(sidebar);
      keyDown(sidebar, { key: 'Escape' });
      expect(document.activeElement).toBe(toggleOf(container));
    });
  });

  describe('a closed sidebar', () => {
    it('is out of reach, and still there', () => {
      const { container, layout, sidebar, state } = show();
      click(byLabel(container, 'Search'));
      typeInto(container.querySelector('input')!, 'two');
      const list = container.querySelector('.str-agents__history__list')!;
      expect(isInert(sidebar)).toBe(false);

      act(() => layout()!.toggle());
      expect(isInert(sidebar)).toBe(true);
      act(() => layout()!.toggle());
      expect(isInert(sidebar)).toBe(false);
      expect(container.querySelector('.str-agents__history__list')).toBe(list);
      expect(container.querySelector('input')?.value).toBe('two');
      expect(state.state.getLatestValue().search).toBe('two');
    });

    it('takes a menu and a dialog with it, and saves a rename', () => {
      const { container, layout, state } = show();
      const rename = vi.spyOn(state, 'rename').mockResolvedValue(true);
      const menu = () => container.querySelector('[role="menu"]');
      const toggleTwice = () => {
        act(() => layout()!.toggle());
        expect(menu()).toBeNull();
        expect(container.querySelector('dialog')).toBeNull();
        expect(document.activeElement).toBe(toggleOf(container));
        act(() => layout()!.toggle());
        expect(menu()).toBeNull();
        expect(container.querySelector('dialog')).toBeNull();
      };
      click(byLabel(container, 'More options'));
      toggleTwice();

      click(byLabel(container, 'More options'));
      click(buttonsNamed(menu()!, 'Delete')[0]!);
      toggleTwice();

      click(byLabel(container, 'More options'));
      click(buttonsNamed(menu()!, 'Rename')[0]!);
      typeInto(container.querySelector('input')!, 'Ohrid');
      toggleTwice();
      expect(rename.mock.calls).toEqual([['one', 'Ohrid']]);
      expect(container.querySelector('input')).toBeNull();
    });
  });

  describe('focus', () => {
    it('goes between the toggle and the close button', () => {
      const { container } = show();
      act(() => closeOf(container).focus());
      click(closeOf(container));
      expect(document.activeElement).toBe(toggleOf(container));
      click(toggleOf(container)!);
      expect(document.activeElement).toBe(closeOf(container));
      expect(toggleOf(container)).toBeUndefined();
    });

    it('stays where a person is typing when wide', () => {
      const { composer, layout } = show();
      act(() => composer.focus());
      act(() => layout()!.toggle());
      expect(document.activeElement).toBe(composer);
      act(() => layout()!.toggle());
      expect(document.activeElement).toBe(composer);
    });

    it('is not lost to two changes at once', () => {
      const { container, layout } = show();
      act(() => closeOf(container).focus());
      act(() => {
        layout()!.toggle();
        layout()!.toggle();
      });
      expect(document.activeElement).toBe(closeOf(container));
    });

    it('waits for the sidebar to open when the app renders something else first', () => {
      let layout: Layout;
      let rerender: () => void = () => undefined;
      const Around = () => {
        const [, setCount] = useState(0);
        rerender = () => setCount((count) => count + 1);
        return (
          <AgentHistoryLayout
            defaultOpen={false}
            sidebar={
              <AgentHistoryView
                onNewChat={() => undefined}
                onOpen={() => undefined}
                state={history}
              />
            }
          >
            <AgentHistoryToggle />
            <Reader seen={(now) => (layout = now)} />
          </AgentHistoryLayout>
        );
      };
      const history = AgentHistoryState.preview({});
      const { container } = render(<Around />);
      act(() => toggleOf(container)!.focus());
      act(() => {
        startTransition(() => layout!.toggle());
        flushSync(rerender);
        expect(toggleOf(container)).toBeDefined();
      });
      expect(document.activeElement).toBe(closeOf(container));
    });

    it('stays where the app put it as the sidebar closed', () => {
      const { composer, container } = show({
        onOpenChange: () => composer.focus(),
      });
      act(() => closeOf(container).focus());
      click(closeOf(container));
      expect(document.activeElement).toBe(composer);

      width = 800;
      const { container: narrow } = show({ children: <Composer /> });
      click(toggleOf(narrow)!);
      expect(document.activeElement).toBe(closeOf(narrow));
      click(rowOf(narrow, 'two'));
      expect(document.activeElement).toBe(narrow.querySelector('textarea'));
    });

    it('goes with the sidebar as a width closes or opens it, else stays', () => {
      const { composer, container } = show();
      act(() => composer.focus());
      resize(800);
      expect(document.activeElement).toBe(composer);
      resize(1440);
      act(() => rowOf(container, 'two').focus());
      resize(800);
      expect(document.activeElement).toBe(toggleOf(container));
      resize(1440);
      expect(document.activeElement).toBe(closeOf(container));
    });
  });

  it('is a landmark with a name, whatever is in it', () => {
    const { sidebar } = show({ sidebar: <p>Mine</p> });
    expect(sidebar.tagName).toBe('ASIDE');
    expect(sidebar.getAttribute('aria-label')).toBe('Conversations');
  });

  it('shows no toggle, and no close button, outside a layout', () => {
    const seen = vi.fn();
    const { container } = render(
      <>
        <AgentHistoryToggle />
        <Reader seen={seen} />
        <AgentHistoryView
          onNewChat={() => undefined}
          onOpen={() => undefined}
          state={AgentHistoryState.preview({})}
        />
      </>,
    );
    expect(toggleOf(container)).toBeUndefined();
    expect(queryByLabel(container, 'Close sidebar')).toBeUndefined();
    expect(seen).toHaveBeenLastCalledWith(undefined);
  });
});

/** An app that puts focus in its composer as the sidebar closes. */
const Composer = () => {
  const { isOpen } = useAgentHistoryLayout()!;
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!isOpen) {
      field.current?.focus();
    }
  }, [isOpen]);
  return (
    <>
      <AgentHistoryToggle />
      <textarea ref={field} />
    </>
  );
};
