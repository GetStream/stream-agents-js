import { RouterError } from '@stream-io/stream-agents';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  ComponentFactoryProvider,
  SessionErrorState,
  SuggestionCardDeck,
} from '../src/index.js';
import { click, keyDown, queryByLabel, render } from './render.js';

/** The front card's own button, which picks it or opens the stack. */
const front = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('.str-agents__suggestions__item')!;
/** The card around a card's button, which carries its place in the stack. */
const cardOf = (button: HTMLElement) =>
  button.closest<HTMLElement>('.str-agents__suggestions__card')!;

describe('SuggestionCardDeck', () => {
  it('shows a card with its icon, title and line, and asks what it says to ask', () => {
    const asked: string[] = [];
    const { container } = render(
      <SuggestionCardDeck
        onSuggestionTap={(prompt) => asked.push(prompt)}
        suggestions={[
          {
            title: "What's on my calendar today?",
            description: "List today's meetings with their times",
            icon: <svg data-testid="calendar" />,
            prompt: 'List my meetings for today',
          },
        ]}
      />,
    );

    expect(
      container.querySelector('.str-agents__suggestions__title')?.textContent,
    ).toBe("What's on my calendar today?");
    expect(
      container.querySelector('.str-agents__suggestions__description')
        ?.textContent,
    ).toBe("List today's meetings with their times");
    expect(
      container.querySelector('.str-agents__suggestions__icon svg'),
    ).not.toBeNull();
    expect(queryByLabel(container, 'Next suggestion')).toBeUndefined();

    click(front(container));
    expect(asked).toEqual(['List my meetings for today']);
  });

  const starters = ['Plan my day', 'Summarise my inbox', 'Draft a reply'];
  const setUp = () => {
    const asked: string[] = [];
    const view = render(
      <SuggestionCardDeck
        onSuggestionTap={(prompt) => asked.push(prompt)}
        suggestions={starters}
      />,
    );
    const group = view.container.querySelector<HTMLElement>(
      '.str-agents__suggestions',
    )!;
    const cards = () => [
      ...view.container.querySelectorAll<HTMLButtonElement>(
        '.str-agents__suggestions__item',
      ),
    ];
    return { ...view, asked, cards, group };
  };
  const pointer = (element: Element, type: string, pointerType: string) =>
    act(() => {
      element.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerType }),
      );
    });

  it('stacks several, with only the front card in reach, and opens into a list on a press', () => {
    const { asked, cards, group } = setUp();
    expect(group.getAttribute('data-count')).toBe('3');
    expect(group.hasAttribute('data-open')).toBe(false);
    expect(
      cards().map((card) => cardOf(card).getAttribute('data-depth')),
    ).toEqual(['0', '1', '2']);
    expect(cardOf(cards()[1]!).getAttribute('aria-hidden')).toBe('true');
    expect(cards()[1]!.tabIndex).toBe(-1);

    // Neither the pointer passing over it nor the keyboard reaching it opens it.
    pointer(group, 'pointerover', 'mouse');
    act(() => cards()[0]!.focus());
    expect(group.hasAttribute('data-open')).toBe(false);

    click(cards()[0]!);
    expect(asked).toEqual([]);
    expect(group.hasAttribute('data-open')).toBe(true);
    // It keeps the stack's height, so what is around it stays where it is.
    expect(group.style.height).not.toBe('');
    expect(
      cards().every((card) => !cardOf(card).hasAttribute('data-depth')),
    ).toBe(true);
    // Focus goes to the list's first card, the one in reach of Tab.
    expect(document.activeElement).toBe(cards()[0]);
    expect(cards().map((card) => card.tabIndex)).toEqual([0, -1, -1]);
  });

  it('asks the card picked from the list, once the others have faded, and stacks them again', () => {
    vi.useFakeTimers();
    try {
      const { asked, cards, group } = setUp();
      click(cards()[0]!);
      click(cards()[1]!);
      expect(group.querySelector('[data-chosen]')).not.toBeNull();
      expect(cardOf(cards()[1]!).hasAttribute('data-chosen')).toBe(true);
      expect(asked).toEqual([]);
      // A second pick while the first is under way asks nothing more.
      click(cards()[2]!);

      act(() => vi.advanceTimersByTime(200));
      expect(asked).toEqual(['Summarise my inbox']);
      expect(group.hasAttribute('data-open')).toBe(false);
      expect(group.style.height).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves through the list with the arrow keys, and stacks it again on Escape', () => {
    const { cards, group } = setUp();
    click(cards()[0]!);
    keyDown(cards()[0]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cards()[1]);
    expect(cards()[1]!.tabIndex).toBe(0);
    keyDown(cards()[1]!, { key: 'End' });
    expect(document.activeElement).toBe(cards()[2]);
    keyDown(cards()[2]!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cards()[0]);
    keyDown(cards()[0]!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(cards()[2]);

    keyDown(cards()[2]!, { key: 'Escape' });
    expect(group.hasAttribute('data-open')).toBe(false);
    expect(document.activeElement).toBe(cards()[0]);
  });

  it('stacks the list again on a press beside it', () => {
    const { cards, group } = setUp();
    click(cards()[0]!);
    pointer(cards()[1]!, 'pointerdown', 'touch');
    expect(group.hasAttribute('data-open')).toBe(true);
    pointer(document.body, 'pointerdown', 'touch');
    expect(group.hasAttribute('data-open')).toBe(false);
  });

  it('asks the card picked and stacks the cards again at once under reduced motion', () => {
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('reduce'),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
    try {
      const { asked, cards, group } = setUp();
      click(cards()[0]!);
      click(cards()[2]!);
      expect(asked).toEqual(['Draft a reply']);
      expect(group.hasAttribute('data-open')).toBe(false);
      expect(group.style.height).toBe('');
    } finally {
      matchMedia.mockRestore();
    }
  });

  it('still asks the card picked when the starters go before its fade ends', () => {
    vi.useFakeTimers();
    try {
      const { asked, cards, unmount } = setUp();
      click(cards()[0]!);
      click(cards()[1]!);
      unmount();
      expect(asked).toEqual(['Summarise my inbox']);
      act(() => vi.advanceTimersByTime(200));
      expect(asked).toEqual(['Summarise my inbox']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says the front card of a stack opens them all, and shows short titles in the list', () => {
    const { container } = render(
      <SuggestionCardDeck
        onSuggestionTap={() => undefined}
        suggestions={[
          { title: "What's on my calendar today?", shortTitle: 'Calendar' },
          'Plan my day',
        ]}
      />,
    );
    expect(front(container).getAttribute('aria-label')).toBe(
      "What's on my calendar today?",
    );
    expect(front(container).getAttribute('aria-description')).toBe(
      'Shows all the suggestions',
    );
    click(front(container));
    expect(front(container).hasAttribute('aria-description')).toBe(false);
    expect(
      [...container.querySelectorAll('.str-agents__suggestions__title')].map(
        (title) => title.textContent,
      ),
    ).toEqual(['Calendar', 'Plan my day']);
  });

  it("doesn't let the list scroll while its cards rise into place", () => {
    vi.useFakeTimers();
    try {
      const { cards, group } = setUp();
      click(cards()[0]!);
      const deck = () => group.querySelector('.str-agents__suggestions__deck')!;
      expect(deck().hasAttribute('data-settling')).toBe(true);
      // The last of three cards starts 80ms after the first, and takes 380ms.
      act(() => vi.advanceTimersByTime(459));
      expect(deck().hasAttribute('data-settling')).toBe(true);
      act(() => vi.advanceTimersByTime(1));
      expect(deck().hasAttribute('data-settling')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the list from scrolling for the whole rise when it opens again soon after closing', () => {
    vi.useFakeTimers();
    try {
      const { cards, group } = setUp();
      const deck = () => group.querySelector('.str-agents__suggestions__deck')!;
      click(cards()[0]!);
      act(() => vi.advanceTimersByTime(150));
      keyDown(cards()[0]!, { key: 'Escape' });
      act(() => vi.advanceTimersByTime(150));
      click(cards()[0]!);
      // Past the first opening's rise, the second one is still under way.
      act(() => vi.advanceTimersByTime(400));
      expect(deck().hasAttribute('data-settling')).toBe(true);
      act(() => vi.advanceTimersByTime(60));
      expect(deck().hasAttribute('data-settling')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says as the list opens and closes, and closes from outside', () => {
    const changes: boolean[] = [];
    const deckWith = (isExpanded: boolean) => (
      <SuggestionCardDeck
        isExpanded={isExpanded}
        onExpandedChange={(expanded) => changes.push(expanded)}
        onSuggestionTap={() => {}}
        suggestions={starters}
      />
    );
    const { container, rerender } = render(deckWith(false));
    const group = container.querySelector('.str-agents__suggestions')!;
    // Told it is closed, a press asks to open it, and it opens once told to.
    click(front(container));
    expect(changes).toEqual([true]);
    expect(group.hasAttribute('data-open')).toBe(false);
    rerender(deckWith(true));
    expect(group.hasAttribute('data-open')).toBe(true);
    expect(changes).toEqual([true]);
    rerender(deckWith(false));
    expect(group.hasAttribute('data-open')).toBe(false);
    // Focus goes back to the stack.
    expect(document.activeElement).toBe(front(container));
    rerender(deckWith(true));
    expect(group.hasAttribute('data-open')).toBe(true);
  });

  it('says it is closed when told to open with a single card', () => {
    const changes: boolean[] = [];
    render(
      <SuggestionCardDeck
        isExpanded
        onExpandedChange={(expanded) => changes.push(expanded)}
        onSuggestionTap={() => {}}
        suggestions={['Plan my day']}
      />,
    );
    expect(changes).toEqual([false]);
  });

  it('gives a lone card the front card of a stack, without saying it opens more', () => {
    const { container } = render(
      <SuggestionCardDeck
        onSuggestionTap={() => {}}
        suggestions={['Plan my day']}
      />,
    );
    expect(cardOf(front(container)).getAttribute('data-depth')).toBe('0');
    expect(front(container).getAttribute('aria-description')).toBeNull();
    expect(cardOf(front(container)).hasAttribute('aria-hidden')).toBe(false);
  });

  it("shows a card's button once the list is open, which asks it at once", () => {
    const sent: string[] = [];
    const tapped: string[] = [];
    const changes: boolean[] = [];
    const { container } = render(
      <SuggestionCardDeck
        onExpandedChange={(expanded) => changes.push(expanded)}
        onSuggestionSend={(prompt) => sent.push(prompt)}
        onSuggestionTap={(prompt) => tapped.push(prompt)}
        suggestions={[
          {
            title: "What's on my calendar?",
            actionTitle: 'Check my calendar',
            prompt: 'List my meetings',
          },
          'Plan my day',
        ]}
      />,
    );
    const action = () =>
      container.querySelector<HTMLButtonElement>(
        '.str-agents__suggestions__action',
      );
    expect(action()).toBeNull();
    click(front(container));
    expect(action()?.textContent).toBe('Check my calendar');
    click(action()!);
    expect(sent).toEqual(['List my meetings']);
    expect(tapped).toEqual([]);
    expect(changes).toEqual([true, false]);
  });

  it('shows no button without a way to send', () => {
    const { container } = render(
      <SuggestionCardDeck
        onSuggestionTap={() => undefined}
        suggestions={[
          { title: "What's on my calendar?", actionTitle: 'Check my calendar' },
          'Plan my day',
        ]}
      />,
    );
    click(front(container));
    expect(
      container.querySelector('.str-agents__suggestions__action'),
    ).toBeNull();
  });

  it('shows the inside of each card from the SuggestionContent slot', () => {
    const { container } = render(
      <ComponentFactoryProvider
        componentFactory={{
          SuggestionContent: ({ card, index }) => (
            <span className="own">{`${index}: ${card.title}`}</span>
          ),
        }}
      >
        <SuggestionCardDeck
          onSuggestionTap={() => undefined}
          suggestions={['Plan my day', 'Draft a reply']}
        />
      </ComponentFactoryProvider>,
    );
    expect(
      [...container.querySelectorAll('.own')].map((own) => own.textContent),
    ).toEqual(['0: Plan my day', '1: Draft a reply']);
  });
});

describe('SessionErrorState', () => {
  it('says a usage limit was reached when a spend limit refused the session', () => {
    const { container } = render(
      <SessionErrorState
        failed={{
          kind: 'failed',
          message: 'Payment required',
          isOffline: false,
          cause: new RouterError(402, 'POST /v1/sessions', 'Payment required', {
            code: 'spend_limit_reached',
          }),
        }}
        onRetry={() => undefined}
      />,
    );
    expect(
      container.querySelector('.str-agents__session-error__title')?.textContent,
    ).toBe('Usage limit reached');
  });
});
