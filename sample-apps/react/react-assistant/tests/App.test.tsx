// @vitest-environment happy-dom
import type { Schemas } from '@stream-io/stream-agents';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App';
import { EARLIER, FakeChannel, router, settle, until } from './fakes';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** The agent's sessions, which each test starts with two conversations in. */
const sessions = vi.hoisted(() => ({
  query: vi.fn(),
  search: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  attach: vi.fn(),
  create: vi.fn(),
}));

vi.mock('../src/assistant', () => ({
  Assistant: {
    streamApiKey: 'key',
    agentName: 'assistant',
    returnUrl: 'http://localhost/connected.html',
    user: { id: 'juno-owner', name: 'Alex' },
  },
  agents: { agent: () => ({ sessions }) },
  signIn: async () => undefined,
}));

const COLLAPSED = 'juno.sidebar-collapsed';

const row = (id: string, title: string) =>
  ({
    id,
    title,
    conversation_id: `agent:${id}`,
    created_at: '2026-12-21T09:00:00Z',
  }) as Schemas['Session'];

const LISBON = row('lisbon', 'Weekend in Lisbon');
const DINNER = row('dinner', 'Dinner ideas');

const pageOf = (items: Schemas['Session'][]) => ({ items, has_more: false });

/** What the router lists, and how wide the page is. */
let listed: Schemas['Session'][];
let width: number;
let mounted: { root: Root; container: HTMLElement } | undefined;

beforeEach(() => {
  listed = [LISBON, DINNER];
  width = 1440;
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(
    () => width,
  );
  const { deps, open } = router(new FakeChannel(EARLIER));
  open();
  sessions.attach.mockImplementation((id: string) => deps.open(id));
  sessions.create.mockImplementation(() => deps.open(undefined));
  sessions.query.mockImplementation(async () => pageOf(listed));
  sessions.search.mockImplementation(async (text: string) =>
    pageOf(listed.filter(({ title }) => title?.includes(text))),
  );
  sessions.delete.mockImplementation(async (id: string) => {
    listed = listed.filter((session) => session.id !== id);
  });
});

afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.container.remove();
  mounted = undefined;
  vi.restoreAllMocks();
  Object.values(sessions).forEach((method) => method.mockReset());
});

/** The page, once it is signed in and its history is read. */
async function show(): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  mounted = { root, container };
  act(() => root.render(<App />));
  await found(() => button('Dinner ideas'));
  return container;
}

async function found<T>(find: () => T | null | undefined): Promise<T> {
  const deadline = Date.now() + 3000;
  for (;;) {
    const value = find();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await act(settle);
  }
}

/** The button of that label or text, anywhere on the page: a menu is over it. */
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) =>
      each.getAttribute('aria-label') === name ||
      each.textContent?.trim() === name,
  );

const press = async (name: string) => {
  const pressed = await found(() => button(name));
  await act(async () => pressed.click());
};

const write = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      'value',
    )?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

/** Searches the history, and waits for the answer. */
async function search(text: string) {
  await write(
    document.querySelector<HTMLInputElement>(
      '.str-agents__history [type="search"]',
    )!,
    text,
  );
  await found(() => sessions.search.mock.calls.length);
  await act(settle);
}

const shortcut = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', {
    key: '.',
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => void document.body.dispatchEvent(event));
  return event;
};

const isSidebarOpen = () => button('Open sidebar') === undefined;
const heading = () => document.querySelector('h1')?.textContent;
const conversationInUrl = () =>
  new URLSearchParams(window.location.search).get('conversation');

describe('the sidebar', () => {
  it('toggles the sidebar with Cmd+. and Ctrl+., and remembers a wide one', async () => {
    await show();
    expect(isSidebarOpen()).toBe(true);

    expect(shortcut({ metaKey: true }).defaultPrevented).toBe(true);
    expect(isSidebarOpen()).toBe(false);
    expect(localStorage.getItem(COLLAPSED)).toBe('true');

    shortcut({ ctrlKey: true });
    expect(isSidebarOpen()).toBe(true);
    expect(localStorage.getItem(COLLAPSED)).toBe('false');

    // Not a dot that is typed, nor again and again while the keys are held.
    expect(shortcut({}).defaultPrevented).toBe(false);
    shortcut({ ctrlKey: true, repeat: true });
    expect(isSidebarOpen()).toBe(true);
  });

  it('starts as a wide one was left', async () => {
    localStorage.setItem(COLLAPSED, 'true');
    await show();
    expect(isSidebarOpen()).toBe(false);
  });

  it('lists what was started on another device once it is opened again', async () => {
    await show();
    listed = [row('tokyo', 'Ten days in Tokyo'), ...listed];
    shortcut({ metaKey: true });
    await act(settle);
    expect(button('Ten days in Tokyo')).toBeUndefined();

    shortcut({ metaKey: true });
    await found(() => button('Ten days in Tokyo'));
  });

  it('remembers nothing of one over the conversation', async () => {
    width = 800;
    await show();
    expect(isSidebarOpen()).toBe(false);

    shortcut({ ctrlKey: true });
    expect(isSidebarOpen()).toBe(true);
    expect(localStorage.getItem(COLLAPSED)).toBeNull();
  });
});

describe('voice mode on a narrow window', () => {
  it('has the top bar under it out of reach, which a wide one shows', async () => {
    const isTopBarInert = () =>
      document.querySelector('.top-bar')!.hasAttribute('inert');
    width = 800;
    await show();
    expect(isTopBarInert()).toBe(false);
    await press('Start voice mode');
    await found(isTopBarInert);
    await press('Open chat');
    expect(isTopBarInert()).toBe(false);

    act(() => mounted!.root.unmount());
    mounted!.container.remove();
    width = 1440;
    await show();
    await press('Start voice mode');
    await found(() => document.querySelector('[aria-label="Talking to Juno"]'));
    expect(isTopBarInert()).toBe(false);
  });

  it('stays up as Escape closes the sidebar over it', async () => {
    width = 800;
    await show();
    await press('Start voice mode');
    const isTalking = () =>
      document.querySelector('[aria-label="Talking to Juno"]') !== null;
    await found(isTalking);

    shortcut({ metaKey: true });
    expect(isSidebarOpen()).toBe(true);
    const inSidebar = document.activeElement!;
    expect(inSidebar.closest('.str-agents__history')).not.toBeNull();
    const escape = () =>
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
    act(() => void inSidebar.dispatchEvent(escape()));
    expect(isSidebarOpen()).toBe(false);
    expect(isTalking()).toBe(true);

    // The next one is voice mode's own: the chat shows, with the call going on over it.
    const bar = () => document.querySelector('.str-agents__voice-call-bar');
    expect(bar()).toBeNull();
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => void document.body.dispatchEvent(escape()));
    expect(isTalking()).toBe(false);
    expect(bar()).not.toBeNull();
    expect(document.activeElement?.tagName).toBe('TEXTAREA');

    const back = bar()!.querySelector<HTMLButtonElement>('button')!;
    act(() => back.click());
    expect(isTalking()).toBe(true);
  });
});

describe('the call over the conversation', () => {
  it('has the focus, and nothing of the chat behind it is reachable', async () => {
    await show();
    await press('Dinner ideas');
    await press('Start voice mode');
    const call = await found(() =>
      document.querySelector('[aria-label="Talking to Juno"]'),
    );
    const chat = document.querySelector('.str-agents__session, .chat')!;
    expect(chat.closest('[inert]')).not.toBeNull();
    expect(call.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(call);

    await press('Open chat');
    expect(chat.closest('[inert]')).toBeNull();
  });
});

describe('the focus as a call ends', () => {
  const composer = () =>
    document.querySelector('.str-agents__message-composer__text-input');

  it('goes to the composer from the call, and from its bar', async () => {
    await show();
    await press('Dinner ideas');
    await press('Start voice mode');
    await press('Hang up');
    await found(() => document.activeElement === composer());

    await press('Start voice mode');
    await press('Open chat');
    const hangUp = button('Hang up')!;
    act(() => hangUp.focus());
    act(() => hangUp.click());
    await found(() => document.activeElement === composer());
  });

  it('stays where the person moved it', async () => {
    await show();
    await press('Dinner ideas');
    await press('Start voice mode');
    await press('Open chat');
    const field = document.querySelector<HTMLInputElement>(
      '.str-agents__history [type="search"]',
    )!;
    act(() => field.focus());
    await press('Hang up');
    await act(settle);
    expect(document.activeElement).toBe(field);
  });
});

describe('the open conversation', () => {
  it('is a page of its own that Back returns from', async () => {
    await show();
    const push = vi.spyOn(window.history, 'pushState');
    await press('Dinner ideas');
    expect(conversationInUrl()).toBe('dinner');
    expect(heading()).toBe('Dinner ideas');
    expect(document.title).toBe('Dinner ideas · Juno');

    await press('New chat');
    expect(conversationInUrl()).toBeNull();
    expect(heading()).toBe('Juno');
    expect(push).toHaveBeenCalledTimes(2);
  });

  it('is started from the top bar while the sidebar is closed', async () => {
    const inTopBar = () =>
      document.querySelector<HTMLElement>('.top-bar [aria-label="New chat"]');
    await show();
    await press('Dinner ideas');
    expect(inTopBar()).toBeNull();

    shortcut({ metaKey: true });
    await act(async () => inTopBar()!.click());
    expect(conversationInUrl()).toBeNull();
  });

  it('is called what the router calls it by now, though its search leaves it out for that', async () => {
    await show();
    await search('Dinner');
    await press('Dinner ideas');
    await found(() => heading() === 'Dinner ideas');
    listed = [LISBON, row('dinner', 'Recipes')];
    // The page reads the list again as a call is over.
    await press('Start voice mode');
    await press('Hang up');
    await found(() => heading() === 'Recipes');
    await found(() => !button('Dinner ideas'));
    expect(button('Recipes')).toBeUndefined();
    expect(conversationInUrl()).toBe('dinner');
  });

  describe('found by a search, before the list has it loaded', () => {
    const openOld = async (title: string) => {
      await show();
      // Not among those the list reads first.
      const old = [row('old', title)];
      sessions.search.mockImplementation(async () => pageOf(old));
      await search('Rome');
      await press(title);
      expect(conversationInUrl()).toBe('old');
      expect(heading()).toBe(title);
      await found(() => sessions.search.mock.lastCall?.[0] !== 'Rome');
      await act(settle);
    };
    const chooseFor = async (id: string, action: string) => {
      await act(async () =>
        document
          .querySelector<HTMLElement>(
            `.str-agents__history__more[data-id="${id}"]`,
          )!
          .click(),
      );
      await press(action);
    };

    it('is called what the search found, and then what it is renamed', async () => {
      await openOld('Trip to Rome -"cheap');
      // Asked for by words alone, not by what a search takes for an operator.
      expect(sessions.search.mock.lastCall?.[0]).toBe('Trip to Rome   cheap');

      await chooseFor('old', 'Rename');
      const field = document.querySelector<HTMLInputElement>(
        '.str-agents__history li input',
      )!;
      await write(field, 'Holiday');
      await act(async () => field.blur());
      expect(heading()).toBe('Holiday');
    });

    it('leaves the URL without a trace once it is deleted', async () => {
      await openOld('Trip to Rome');
      const push = vi.spyOn(window.history, 'pushState');
      const replace = vi.spyOn(window.history, 'replaceState');
      await chooseFor('old', 'Delete');
      await found(() => document.querySelector('[role="alertdialog"], dialog'));
      await press('Delete');

      await until(() => conversationInUrl() === null);
      expect(replace).toHaveBeenCalledTimes(1);
      expect(push).not.toHaveBeenCalled();
    });
  });

  it('leaves the URL without a trace once it is deleted', async () => {
    await show();
    await press('Dinner ideas');
    const push = vi.spyOn(window.history, 'pushState');
    const replace = vi.spyOn(window.history, 'replaceState');

    await act(async () =>
      document
        .querySelector<HTMLElement>(
          '.str-agents__history__more[data-id="dinner"]',
        )!
        .click(),
    );
    await press('Delete');
    // The menu's Delete asks first, in a dialog with one of its own.
    await found(() => document.querySelector('[role="alertdialog"], dialog'));
    await press('Delete');

    await until(() => conversationInUrl() === null);
    expect(sessions.delete).toHaveBeenCalledWith('dinner');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('keeps its title, and its place for Back, while a search leaves it out', async () => {
    await show();
    await press('Dinner ideas');
    await search('Lisbon');
    await found(() => !button('Dinner ideas'));
    expect(heading()).toBe('Dinner ideas');

    const push = vi.spyOn(window.history, 'pushState');
    await press('New chat');
    expect(conversationInUrl()).toBeNull();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('is listed from its first question on, before that is answered', async () => {
    await show();
    listed = [row('new-1', ''), ...listed];

    await write(document.querySelector('textarea')!, 'Plan a weekend');
    await press('Send');

    await found(() => button('New conversation'));
    expect(conversationInUrl()).toBe('new-1');
    expect(heading()).toBe('New conversation');
  });

  it('is listed as it is first talked to, and read again once the call is over', async () => {
    await show();
    listed = [row('new-1', ''), ...listed];

    await press('Start voice mode');
    await found(() => button('New conversation'));

    listed = [row('new-1', 'Reminder to call mum'), ...listed.slice(1)];
    await press('Hang up');
    await found(() => button('Reminder to call mum'));
  });
});
