import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  AgentSessionView,
  AIReplyActionsView,
  MessageComposer,
  type MessageComposerProps,
  thinkHarderChatOption,
  type TopBarProps,
} from '../src/index.js';
import { question, reply } from './fixtures.js';
import {
  byLabel,
  click,
  keyDown,
  queryByLabel,
  render,
  typeInto,
  waitFor,
} from './render.js';
import { english } from './translate.js';

const FAILED = {
  kind: 'failed',
  message: "The agent wasn't found",
  cause: undefined,
  isOffline: false,
} as const;

describe('AgentSessionView', () => {
  it('keeps a draft through rerenders but resets it when the conversation changes', () => {
    const state = AgentSessionState.preview({ messages: [] });
    const { container, rerender } = render(<AgentSessionView state={state} />);
    const input = () => container.querySelector('textarea')!;
    typeInto(input(), 'Only for A');
    rerender(<AgentSessionView state={state} />);
    expect(input().value).toBe('Only for A');
    rerender(
      <AgentSessionView state={AgentSessionState.preview({ messages: [] })} />,
    );
    expect(input().value).toBe('');
  });

  it("shows the preview's conversation: the question, and the reply's markdown with its code", async () => {
    const { container } = render(
      <AgentSessionView state={AgentSessionState.preview({ reply: null })} />,
    );

    // A view that dropped the messages, or the reply's markdown, fails here.
    expect(
      container.querySelector('.str-agents__user-message')?.textContent,
    ).toContain('How do I show a conversation with an agent in React?');
    const answer = container.querySelector('.str-agents__assistant-message');
    expect(answer?.querySelector('code.str-agents__code')?.textContent).toBe(
      'AgentSessionState',
    );
    await waitFor(() =>
      expect(answer?.querySelector('pre')?.textContent).toContain(
        '<AgentSessionView state={state} />',
      ),
    );
  });

  it('shows the empty state, and no messages, for a conversation without any', () => {
    const { container } = render(
      <AgentSessionView
        state={AgentSessionState.preview({ messages: [], reply: null })}
      />,
    );

    expect(container.querySelector('.str-agents__empty-state')).not.toBeNull();
    expect(container.querySelector('.str-agents__user-message')).toBeNull();
  });

  it('shows why the session failed in place of the conversation, with a retry', () => {
    const state = AgentSessionState.preview({
      messages: [],
      reply: null,
      connection: FAILED,
    });
    const { container } = render(<AgentSessionView state={state} />);

    expect(
      container.querySelector('.str-agents__session-error')?.textContent,
    ).toContain("Couldn't connect");
    expect(container.querySelector('.str-agents__message-list')).toBeNull();
    expect(
      container.querySelector('.str-agents__message-composer__form'),
    ).toBeNull();
  });

  // Defect: the composer going away, and the focus with it, under the person writing in it.
  it('keeps the composer, its focus and what is written while a new conversation opens, or could not', () => {
    const state = AgentSessionState.preview({
      connection: { kind: 'idle' },
      messages: [],
      reply: null,
    });
    const { container } = render(<AgentSessionView state={state} />);
    const input = container.querySelector('textarea')!;
    input.focus();
    typeInto(input, 'Plan a trip');

    act(() => state.state.partialNext({ connection: { kind: 'connecting' } }));
    expect(container.querySelector('.str-agents__connecting-state')).toBeNull();
    expect(container.querySelector('textarea')).toBe(input);

    act(() => state.state.partialNext({ connection: FAILED }));
    expect(container.querySelector('.str-agents__session-error')).toBeNull();
    expect(container.querySelector('textarea')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Plan a trip');
    expect(
      container.querySelector('.str-agents__connection-failed-banner')
        ?.textContent,
    ).toContain("The agent wasn't found");
  });

  // Defect: nothing to write in until a past conversation's messages arrive.
  it('has the composer while a conversation opens, and keeps it and what is written once it has', () => {
    const state = AgentSessionState.preview({
      connection: { kind: 'connecting' },
      messages: [],
      reply: null,
    });
    const { container } = render(<AgentSessionView state={state} />);
    expect(
      container.querySelector('.str-agents__connecting-state'),
    ).not.toBeNull();
    const input = container.querySelector('textarea')!;
    input.focus();
    typeInto(input, 'And tomorrow?');

    act(() =>
      state.state.partialNext({
        connection: { kind: 'ready' },
        hasMessages: true,
        messages: [question('q1', 'Hi'), reply('r1', 'Hello')],
      }),
    );
    expect(container.querySelector('.str-agents__user-message')).not.toBeNull();
    expect(container.querySelector('textarea')).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('And tomorrow?');
  });

  // Defect: the messages and the composer going away when a session could not open again.
  it('keeps the messages when the session could not open again, and says why over them, with a retry', () => {
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('r1', 'Hello')],
      reply: null,
    });
    const open = vi.spyOn(state, 'open');
    const { container } = render(<AgentSessionView state={state} />);

    act(() => state.state.partialNext({ connection: FAILED }));
    expect(container.querySelector('.str-agents__user-message')).not.toBeNull();
    expect(container.querySelector('textarea')).not.toBeNull();
    const banner = () =>
      container.querySelector('.str-agents__connection-failed-banner');
    expect(banner()?.textContent).toContain("The agent wasn't found");
    click(banner()!.querySelector('button')!);
    expect(open).toHaveBeenCalledTimes(1);

    act(() => state.state.partialNext({ connection: { kind: 'ready' } }));
    expect(banner()).toBeNull();
  });

  it('puts a suggestion the person picks in the composer, with focus, and offers suggestions only while the conversation is empty', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <AgentSessionView state={state} suggestions={['Where is my order?']} />,
    );

    const suggestion = container.querySelector<HTMLButtonElement>(
      '.str-agents__suggestions__item',
    );
    expect(suggestion?.getAttribute('aria-label')).toBe('Where is my order?');
    click(suggestion!);

    // Not asked yet: it waits in the composer, to send as it is or change first.
    const input = container.querySelector('textarea')!;
    expect(state.state.getLatestValue().messages).toEqual([]);
    expect(input.value).toBe('Where is my order?');
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(input.value.length);
    // The starters step aside: only the greeting stays.
    expect(container.querySelector('.str-agents__suggestions')).toBeNull();

    keyDown(input, { key: 'Enter' });
    expect(
      state.state
        .getLatestValue()
        .messages.map(({ role, text }) => ({ role, text })),
    ).toEqual([{ role: 'user', text: 'Where is my order?' }]);
    expect(container.querySelector('.str-agents__suggestions')).toBeNull();
  });

  it('puts the starters under the greeting', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <AgentSessionView state={state} suggestions={['Where is my order?']} />,
    );
    const group = container.querySelector('.str-agents__suggestions')!;
    expect(group.closest('.str-agents__message-list__empty')).not.toBeNull();
  });

  it('puts the suggestions away while a photo is attached, and back when it is removed', async () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <AgentSessionView state={state} suggestions={['Where is my order?']} />,
    );
    expect(container.querySelector('.str-agents__suggestions')).not.toBeNull();

    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File(['x'], 'receipt.png', { type: 'image/png' })],
    });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(() =>
      expect(container.querySelector('.str-agents__suggestions')).toBeNull(),
    );

    click(byLabel(container, 'Remove receipt.png'));
    expect(container.querySelector('.str-agents__suggestions')).not.toBeNull();
  });

  it('puts the starters away once one is picked, and back once its text is cleared', () => {
    vi.useFakeTimers();
    try {
      const state = AgentSessionState.preview({ messages: [], reply: null });
      const { container } = render(
        <AgentSessionView
          state={state}
          suggestions={['Where is my order?', 'Track a parcel']}
        />,
      );
      const cards = () => [
        ...container.querySelectorAll<HTMLButtonElement>(
          '.str-agents__suggestions__item',
        ),
      ];
      click(cards()[0]!);
      click(cards()[1]!);
      act(() => vi.advanceTimersByTime(200));

      const input = container.querySelector('textarea')!;
      expect(input.value).toBe('Track a parcel');
      expect(container.querySelector('.str-agents__suggestions')).toBeNull();

      typeInto(input, '');
      expect(cards()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets its top bar close the starters while they are open as a list', () => {
    const TopBar = ({ closeSuggestions, suggestionsOpen }: TopBarProps) =>
      suggestionsOpen ? (
        <button
          aria-label="Close suggestions"
          onClick={closeSuggestions}
          type="button"
        />
      ) : null;
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <AgentSessionView
        componentFactory={{ TopBar }}
        state={state}
        suggestions={['Where is my order?', 'Track a parcel']}
      />,
    );
    const group = container.querySelector('.str-agents__suggestions')!;
    expect(queryByLabel(container, 'Close suggestions')).toBeUndefined();
    click(
      container.querySelector<HTMLButtonElement>(
        '.str-agents__suggestions__item',
      )!,
    );
    expect(group.hasAttribute('data-open')).toBe(true);
    click(byLabel(container, 'Close suggestions'));
    expect(group.hasAttribute('data-open')).toBe(false);
    expect(queryByLabel(container, 'Close suggestions')).toBeUndefined();
  });

  it('puts the suggestions away while there is text in the composer', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(
      <AgentSessionView state={state} suggestions={['Where is my order?']} />,
    );
    const input = container.querySelector('textarea')!;
    typeInto(input, 'Hi');
    expect(container.querySelector('.str-agents__suggestions')).toBeNull();
    typeInto(input, '  ');
    expect(container.querySelector('.str-agents__suggestions')).not.toBeNull();
  });

  it('asks a suggestion with the reasoning effort of the way to ask picked in the composer', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const createResponse = vi.spyOn(state, 'createResponse');
    const option = thinkHarderChatOption(english);
    const WithOptions = (props: MessageComposerProps) => (
      <MessageComposer {...props} chatOptions={[option]} />
    );
    const { container } = render(
      <AgentSessionView
        componentFactory={{ MessageComposer: WithOptions }}
        state={state}
        suggestions={['Plan my trip']}
      />,
    );

    click(byLabel(container, 'Add files'));
    click(
      [
        ...container.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
      ].find((item) => item.textContent?.includes('Think harder'))!,
    );
    click(
      container.querySelector<HTMLButtonElement>(
        '.str-agents__suggestions__item',
      )!,
    );
    keyDown(container.querySelector('textarea')!, { key: 'Enter' });

    // A suggestion asked past the composer, as before, went without the effort the person picked.
    expect(option.reasoningEffort).toBeDefined();
    expect(createResponse).toHaveBeenCalledWith('Plan my trip', {
      reasoningEffort: option.reasoningEffort,
    });
  });

  it('shows no reply actions by default, and those of the ReplyActions slot when given', () => {
    const messages = [
      question('q1', "What's the weather?"),
      reply('r1', 'Sunny, 24°C.'),
    ];
    const plain = render(
      <AgentSessionView
        state={AgentSessionState.preview({ messages, reply: null })}
      />,
    );

    // A default that showed copy or rate buttons under every reply fails here.
    expect(queryByLabel(plain.container, 'Copy')).toBeUndefined();
    expect(
      plain.container.querySelector('.str-agents__reply-actions'),
    ).toBeNull();
    plain.unmount();

    const { container } = render(
      <AgentSessionView
        componentFactory={{ ReplyActions: AIReplyActionsView }}
        state={AgentSessionState.preview({ messages, reply: null })}
      />,
    );
    expect(byLabel(container, 'Copy')).toBeDefined();
  });
});
