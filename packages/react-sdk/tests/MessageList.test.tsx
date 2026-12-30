import {
  AgentSessionState,
  type MessagePart,
  previewMessage,
} from '@stream-io/stream-agents/chat';
import { act, type ReactNode, useEffect } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import {
  AIMarkdown,
  type AIMarkdownCodeBlockProps,
  AIReplyActionsView,
  AssistantMessageItem,
  type AssistantMessageParams,
  type MessageEntryParams,
  MessageList,
  type ScrollToLatestButtonParams,
  type ThinkingViewParams,
} from '../src/index.js';
import { question, reply } from './fixtures.js';
import { render, waitFor } from './render.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MessageList', () => {
  describe('with a turn to reveal', () => {
    const asked = question('q1', 'Hi');
    const first = { ...reply('a1', 'Hello'), turnIds: ['t0', 't1'] };
    const second = { ...reply('a2', 'Here'), turnIds: ['t2'] };
    const scrollerOf = (container: HTMLElement) =>
      container.querySelector('.str-agents__message-list__scroller')!;
    /** The replies are this far down, in content that ends at 5000. */
    const layOut = () => {
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
        function (this: HTMLElement) {
          const tops: Record<string, number> = { a1: 480, a2: 900 };
          return tops[this.dataset['messageId'] ?? ''] ?? 0;
        },
      );
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(5000);
    };

    it('opens there rather than at its end, also once its height is known', () => {
      layOut();
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
        400,
      );
      const state = AgentSessionState.preview({
        messages: [asked, first, second],
        reply: null,
      });
      const shown = (id?: string) =>
        scrollerOf(
          render(
            <MessageList
              state={state}
              {...(id === undefined ? {} : { revealTurnId: id })}
            />,
          ).container,
        ).scrollTop;
      expect(shown('t1')).toBe(480);
      expect(shown()).toBe(5000);
    });

    it('goes there once per turn, also when its message arrives later', async () => {
      layOut();
      const state = AgentSessionState.preview({
        messages: [asked, first],
        reply: null,
      });
      const { container, rerender } = render(
        <MessageList revealTurnId="t1" state={state} />,
      );
      const scroller = scrollerOf(container);
      expect(scroller.scrollTop).toBe(480);

      // The person scrolls on, and is left there.
      scroller.scrollTop = 100;
      rerender(<MessageList revealTurnId="t2" state={state} />);
      expect(scroller.scrollTop).toBe(100);
      act(() => state.state.partialNext({ messages: [asked, first, second] }));
      await waitFor(() => expect(scroller.scrollTop).toBe(900));

      scroller.scrollTop = 100;
      act(() =>
        state.state.partialNext({ messages: [asked, first, { ...second }] }),
      );
      expect(scroller.scrollTop).toBe(100);

      // Asked for again, it goes again.
      rerender(<MessageList state={state} />);
      rerender(<MessageList revealTurnId="t2" state={state} />);
      await waitFor(() => expect(scroller.scrollTop).toBe(900));
    });
  });

  it('shows the suggestions view under the empty view while the conversation is empty', () => {
    const empty = AgentSessionState.preview({ messages: [], reply: null });
    const { container, rerender } = render(
      <MessageList state={empty} suggestionsView={<p>Starters</p>} />,
    );
    expect(
      container.querySelector(
        '.str-agents__message-list__empty .str-agents__message-list__suggestions',
      )?.textContent,
    ).toBe('Starters');

    const talking = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('a1', 'Hello.')],
      reply: null,
    });
    rerender(<MessageList state={talking} suggestionsView={<p>Starters</p>} />);
    expect(
      container.querySelector('.str-agents__message-list__suggestions'),
    ).toBeNull();
  });

  it('fades in the edge above the composer, and the button to the end, while turns go on under it', async () => {
    // The turns' content ends 1000px down; the list shows 400px of it, 80 of them under the composer.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(
      1000,
    );
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('a1', 'Hello.')],
      reply: null,
    });
    const { container } = render(
      <MessageList bottomInset={80} state={state} />,
    );
    const edge = container.querySelector<HTMLElement>(
      '.str-agents__message-list__edge',
    )!;
    expect(edge.style.bottom).toBe('80px');
    const scroller = container.querySelector<HTMLElement>(
      '.str-agents__message-list__scroller',
    )!;
    Object.defineProperty(scroller, 'clientHeight', {
      configurable: true,
      value: 400,
    });
    const scrollTo = async (top: number) => {
      act(() => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event('scroll'));
      });
      await act(() => new Promise((done) => requestAnimationFrame(done)));
    };
    // The button back to the end stays as it fades out, so it can.
    const button = container.querySelector(
      '.str-agents__message-list__to-latest',
    )!;
    expect(
      button.querySelector('.str-agents__message-list__scroll-to-latest'),
    ).not.toBeNull();
    await scrollTo(300);
    expect(edge.hasAttribute('data-shown')).toBe(true);
    expect(button.hasAttribute('data-shown')).toBe(true);
    // The end in view: only the room left for the composer is under it.
    await scrollTo(700);
    expect(edge.hasAttribute('data-shown')).toBe(false);
    expect(button.isConnected).toBe(true);
    expect(button.hasAttribute('data-shown')).toBe(false);
  });

  it('shows the agent thinking under a reply being written whose steps are all over', () => {
    const steps: MessagePart[] = [
      {
        durationMs: 2000,
        id: 'r1',
        isStreaming: false,
        summary: 'Checked the forecast',
        text: 'Looking.',
        type: 'reasoning',
      },
    ];
    const writing = previewMessage({
      id: 'a1',
      isGenerating: true,
      parts: steps,
      role: 'assistant',
      text: '',
    });
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Weather?'), writing],
      reply: null,
      status: { kind: 'streaming' },
    });
    const { container } = render(<MessageList state={state} />);

    // Its backend writes a round of reasoning only once it is done: nothing would show meanwhile.
    expect(
      container.querySelector(
        '.str-agents__message-list__reply .str-agents__thinking',
      ),
    ).not.toBeNull();

    act(() =>
      state.state.partialNext({
        messages: [
          question('q1', 'Weather?'),
          previewMessage({
            ...writing,
            parts: [...steps, { text: 'Sunny.', type: 'text' }],
            text: 'Sunny.',
          }),
        ],
      }),
    );
    expect(container.querySelector('.str-agents__thinking')).toBeNull();
  });

  it('keeps a reply version with nothing in it that has others, with its switcher', () => {
    const empty = previewMessage({
      branch: { count: 2, index: 1, of: 'reply' },
      id: 'a1',
      role: 'assistant',
      text: '',
    });
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), empty],
      reply: null,
    });
    const { container } = render(
      <MessageList
        componentFactory={{ ReplyActions: AIReplyActionsView }}
        state={state}
      />,
    );

    // A version the agent couldn't write is the only way back to the others.
    const switcher = container.querySelector('.str-agents__branch-switcher');
    expect(switcher).not.toBeNull();
    expect(
      switcher?.querySelector('.str-agents__branch-switcher__position')
        ?.textContent,
    ).toMatch(/1\s*\/\s*2/);
  });

  it("shows a reply's actions only once its view has typed its text out", () => {
    let report: ((isWriting: boolean) => void) | undefined;
    const Typing = (params: AssistantMessageParams) => {
      report = params.onWritingChange;
      const { onWritingChange } = params;
      useEffect(() => onWritingChange?.(true), [onWritingChange]);
      return <p>{params.text}</p>;
    };
    const Actions = () => <span className="actions">Actions</span>;
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('a1', 'Hello there.')],
      reply: null,
    });
    const { container } = render(
      <MessageList
        componentFactory={{ AssistantMessage: Typing, ReplyActions: Actions }}
        state={state}
      />,
    );

    // Finished, and still typing out what arrived last: actions now would jump as it grows.
    expect(container.querySelector('.actions')).toBeNull();
    act(() => report?.(false));
    expect(container.querySelector('.actions')).not.toBeNull();
  });

  it('loads older messages again 3 s after a load that failed, while the spinner stays in view', async () => {
    vi.useFakeTimers();
    // The spinner is in view as soon as it is watched.
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(
          private readonly seen: (
            entries: { isIntersecting: boolean }[],
          ) => void,
        ) {}
        observe() {
          this.seen([{ isIntersecting: true }]);
        }
        disconnect() {}
      },
    );
    const state = AgentSessionState.preview({
      messages: [question('q1', 'Hi'), reply('a1', 'Hello.')],
      reply: null,
    });
    act(() => state.state.partialNext({ hasOlderMessages: true }));
    const loads: string[] = [];
    // As `AgentSessionState` settles a load: `false` when it failed, never a rejection.
    vi.spyOn(state, 'loadOlderMessages').mockImplementation(() => {
      loads.push(loads.length === 0 ? 'failed' : 'loaded');
      return Promise.resolve(loads.length > 1);
    });
    render(<MessageList state={state} />);

    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(loads).toEqual(['failed']);
    await act(() => vi.advanceTimersByTimeAsync(2999));
    // Asking at once again would hammer a backend that's down.
    expect(loads).toEqual(['failed']);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(loads).toEqual(['failed', 'loaded']);
  });

  describe("through the factory's slots", () => {
    const talking = () =>
      AgentSessionState.preview({
        messages: [question('q1', 'Hi'), reply('a1', 'Hello.')],
        reply: null,
      });

    it('shows the view for loading older messages, and loads them though it shows nothing', () => {
      vi.useFakeTimers();
      const observed: Element[] = [];
      let see: ((entries: { isIntersecting: boolean }[]) => void) | undefined;
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          constructor(seen: typeof see) {
            see = seen;
          }
          observe(element: Element) {
            observed.push(element);
          }
          disconnect() {}
        },
      );
      const state = talking();
      const load = vi
        .spyOn(state, 'loadOlderMessages')
        .mockResolvedValue(true as never);
      const shown = (view: ReactNode) => (
        <MessageList
          componentFactory={{ OlderMessagesLoadingView: () => view }}
          state={state}
        />
      );
      const { container, rerender } = render(shown('Fetching…'));
      expect(container.textContent).not.toContain('Fetching…');

      act(() => state.state.partialNext({ hasOlderMessages: true }));
      expect(container.textContent).toContain('Fetching…');
      expect(container.querySelector('[role="progressbar"]')).toBeNull();

      rerender(shown(null));
      expect(observed.at(-1)?.isConnected).toBe(true);
      act(() => see?.([{ isIntersecting: true }]));
      act(() => vi.advanceTimersByTime(300));
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('goes to the latest message from a scroll button of its own, kept in its place', () => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(5000);
      const ScrollToLatestButton = ({
        scrollToLatest,
      }: ScrollToLatestButtonParams) => (
        <button onClick={scrollToLatest}>Newest</button>
      );
      const { container } = render(
        <MessageList
          bottomInset={80}
          componentFactory={{ ScrollToLatestButton }}
          state={talking()}
        />,
      );
      const place = container.querySelector<HTMLElement>(
        '.str-agents__message-list__to-latest',
      )!;
      expect(place.style.bottom).toBe('80px');
      const buttons = [...place.querySelectorAll('button')];
      expect(buttons.map(({ textContent }) => textContent)).toEqual(['Newest']);
      const scroller = container.querySelector(
        '.str-agents__message-list__scroller',
      )!;
      const tops: unknown[] = [];
      scroller.scrollTo = ((options: ScrollToOptions) =>
        tops.push(options.top)) as never;

      act(() => buttons[0]!.click());

      expect(tops).toEqual([5000]);
    });

    it('shows the agent thinking, before its reply and between the steps of it', () => {
      const given: ThinkingViewParams[] = [];
      const ThinkingView = (params: ThinkingViewParams) => {
        given.push(params);
        return <p className="mine">Pondering</p>;
      };
      const state = AgentSessionState.preview({
        messages: [question('q1', 'Weather?')],
        reply: null,
        status: { kind: 'thinking', label: undefined },
      });
      const { container } = render(
        <MessageList componentFactory={{ ThinkingView }} state={state} />,
      );
      const mine = () => container.querySelectorAll('.mine').length;
      expect(mine()).toBe(1);
      expect(container.querySelector('.str-agents__thinking')).toBeNull();
      expect(given.at(-1)?.state).toBe(state);

      const step: MessagePart = {
        durationMs: 2000,
        id: 'r1',
        isStreaming: false,
        summary: 'Checked the forecast',
        text: 'Looking.',
        type: 'reasoning',
      };
      act(() =>
        state.state.partialNext({
          messages: [
            question('q1', 'Weather?'),
            previewMessage({
              id: 'a1',
              isGenerating: true,
              parts: [step],
              role: 'assistant',
              text: '',
            }),
          ],
          status: { kind: 'streaming' },
        }),
      );
      expect(
        container.querySelectorAll('.str-agents__message-list__reply .mine'),
      ).toHaveLength(1);
      expect(mine()).toBe(1);
      expect(given.at(-1)?.since).toEqual(expect.any(Number));
    });

    /** Asks and answers `q1`, then has its reply written again five minutes later. */
    const writeAgain = (state: AgentSessionState) => {
      const asked = question('q1', 'Weather?');
      act(() =>
        state.state.partialNext({
          messages: [asked, reply('a1', 'Sunny.')],
          status: { kind: 'idle' },
        }),
      );
      act(() => {
        vi.advanceTimersByTime(300_000);
      });
      act(() =>
        state.state.partialNext({
          messages: [asked],
          status: { kind: 'thinking', label: undefined },
        }),
      );
    };
    const thinkingState = () =>
      AgentSessionState.preview({
        messages: [question('q1', 'Weather?')],
        reply: null,
        status: { kind: 'thinking', label: undefined },
      });

    it('counts the thinking from when a reply is written again, not from its question', () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const given: ThinkingViewParams[] = [];
      const ThinkingView = (params: ThinkingViewParams) => {
        given.push(params);
        return <p>Pondering</p>;
      };
      const state = thinkingState();
      render(<MessageList componentFactory={{ ThinkingView }} state={state} />);
      expect(given.at(-1)?.since).toBe(1_000_000);
      const before = given.length;
      writeAgain(state);
      expect(given.at(-1)?.since).toBe(1_300_000);
      // A view that keeps the first time it is given would count from the question for good.
      expect(given.slice(before).map(({ since }) => since)).not.toContain(
        1_000_000,
      );
    });

    it('counts the seconds afresh in the default view when a reply is written again', () => {
      vi.useFakeTimers({ now: 1_000_000 });
      const state = thinkingState();
      const { container } = render(<MessageList state={state} />);
      writeAgain(state);
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(
        container.querySelector('.str-agents__thinking')?.textContent,
      ).toBe('Thinking… 3s');
    });

    it('wraps each message, and keeps the wrapper as a question on its way arrives', () => {
      const mounts: string[] = [];
      const MessageEntry = ({
        children,
        isFromUser,
        isLatestReply,
        message,
        state,
      }: MessageEntryParams) => {
        const { id } = message;
        useEffect(() => {
          mounts.push(id);
          // Only what it mounts with.
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);
        return (
          <section
            data-from={isFromUser ? 'person' : 'agent'}
            data-latest={isLatestReply}
            data-preview={state.isPreview}
          >
            {children}
          </section>
        );
      };
      const before = [question('q1', 'Hi'), reply('a1', 'Hello.')];
      const state = AgentSessionState.preview({
        messages: [
          ...before,
          previewMessage({
            id: 'p',
            isPending: true,
            role: 'user',
            text: 'And you?',
          }),
        ],
        reply: null,
      });
      const { container } = render(
        <MessageList componentFactory={{ MessageEntry }} state={state} />,
      );
      const entries = () =>
        [...container.querySelectorAll('section')].map(
          ({ dataset, textContent }) => [dataset['from'], textContent],
        );
      expect(entries()).toEqual([
        ['person', expect.stringContaining('Hi')],
        ['agent', expect.stringContaining('Hello.')],
        ['person', expect.stringContaining('And you?')],
      ]);

      act(() =>
        state.state.partialNext({
          messages: [...before, question('q2', 'And you?')],
        }),
      );
      expect(entries()).toHaveLength(3);
      expect(mounts).toEqual(['q1', 'a1', 'p']);
    });

    it("reveals a turn whose reply is in an app's wrapper with a position of its own", () => {
      // The wrapper is 480px down the list, and the reply 20px down the wrapper.
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(
        function (this: HTMLElement) {
          if (this.dataset['messageId'] === 'a1') return 20;
          return this.dataset['wraps'] === 'a1' ? 480 : 0;
        },
      );
      // happy-dom lays nothing out, so it has no `offsetParent`.
      Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
        configurable: true,
        get(this: HTMLElement) {
          return (
            this.parentElement?.closest(
              '[data-wraps], .str-agents__message-list__scroller',
            ) ?? null
          );
        },
      });
      onTestFinished(() => {
        Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
      });
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
        400,
      );
      const MessageEntry = ({ children, message }: MessageEntryParams) => (
        <div data-wraps={message.id}>{children}</div>
      );
      const state = AgentSessionState.preview({
        messages: [
          question('q1', 'Hi'),
          { ...reply('a1', 'Hello'), turnIds: ['t1'] },
        ],
        reply: null,
      });
      const { container } = render(
        <MessageList
          componentFactory={{ MessageEntry }}
          revealTurnId="t1"
          state={state}
        />,
      );
      expect(
        container.querySelector('.str-agents__message-list__scroller')!
          .scrollTop,
      ).toBe(500);
    });
  });

  it('draws only the reply that changed when the conversation updates, not those before it', () => {
    const drawn = new Map<string, number>();
    const CountedReply = (params: AssistantMessageParams) => {
      drawn.set(params.message.id, (drawn.get(params.message.id) ?? 0) + 1);
      return <AssistantMessageItem {...params} />;
    };
    const earlier = [
      question('q1', 'Plan a weekend'),
      reply('r1', 'Two days by the lake.'),
    ];
    const state = AgentSessionState.preview({
      messages: [...earlier, question('q2', 'And food?'), reply('r2', 'Try')],
      reply: null,
    });
    const { container } = render(
      <MessageList
        componentFactory={{ AssistantMessage: CountedReply }}
        state={state}
      />,
    );
    const before = { r1: drawn.get('r1'), r2: drawn.get('r2') };

    // The state keeps the messages that didn't change the same objects.
    for (const text of ['Try the trout', 'Try the trout and the burek.']) {
      act(() =>
        state.state.partialNext({
          messages: [
            ...state.state.getLatestValue().messages.slice(0, -1),
            reply('r2', text),
          ],
        }),
      );
    }

    expect(drawn.get('r1')).toBe(before.r1);
    expect(drawn.get('r2')).toBe((before.r2 ?? 0) + 2);
    expect(container.textContent).toContain('Two days by the lake.');
  });
});

describe('AIMarkdown', () => {
  it("doesn't parse its Markdown again when what it shows didn't change", () => {
    let drawn = 0;
    const codeBlocks = {
      weather: ({ data }: AIMarkdownCodeBlockProps) => {
        drawn += 1;
        return <p>{data}</p>;
      },
    };
    const markdown = '```weather\n21\n```';
    const { container, rerender } = render(
      <AIMarkdown codeBlocks={codeBlocks}>{markdown}</AIMarkdown>,
    );
    rerender(<AIMarkdown codeBlocks={codeBlocks}>{markdown}</AIMarkdown>);
    rerender(<AIMarkdown codeBlocks={codeBlocks}>{markdown}</AIMarkdown>);

    expect(drawn).toBe(1);
    expect(container.textContent).toBe('21');
  });
});
