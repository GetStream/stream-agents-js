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
    // It unfolds in place, with no height of its own.
    expect(group.style.height).toBe('');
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

  const press = (element: Element, clientY = 0) => {
    pointer(element, 'pointerdown', 'touch');
    act(() => {
      element.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, clientY }),
      );
    });
  };

  it('stacks the list again on a press beside it, but not on a swipe', () => {
    const { cards, group } = setUp();
    click(cards()[0]!);
    press(cards()[1]!);
    expect(group.hasAttribute('data-open')).toBe(true);
    press(document.body, 60);
    expect(group.hasAttribute('data-open')).toBe(true);
    press(document.body);
    expect(group.hasAttribute('data-open')).toBe(false);
  });

  it('stacks the list again on a press beside its cards, though still in its group', () => {
    const { cards, group } = setUp();
    click(cards()[0]!);
    // The group runs the width of the conversation, beyond its cards.
    press(group);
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

  describe('under a scroll', () => {
    const reduce = () =>
      vi.spyOn(window, 'matchMedia').mockImplementation(
        (query: string) =>
          ({
            matches: query.includes('reduce'),
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
          }) as unknown as MediaQueryList,
      );
    const scrolled = () => {
      const expanded: boolean[] = [];
      const view = render(
        <div className="str-agents__message-list__scroller">
          <SuggestionCardDeck
            onExpandedChange={(next) => expanded.push(next)}
            onSuggestionTap={() => {}}
            suggestions={starters}
          />
        </div>,
      );
      const scroller = view.container.querySelector<HTMLElement>(
        '.str-agents__message-list__scroller',
      )!;
      const group = view.container.querySelector<HTMLElement>(
        '.str-agents__suggestions',
      )!;
      /** Scrolls the conversation by `deltaY`; says whether the deck kept it from scrolling. */
      const wheel = (
        deltaY: number,
        { deltaX = 0, ctrlKey = false } = {},
      ): boolean => {
        const event = new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX,
          deltaY,
        });
        // happy-dom's WheelEvent takes no modifier keys: set Control as a pinch does.
        Object.defineProperty(event, 'ctrlKey', { value: ctrlKey });
        act(() => {
          scroller.dispatchEvent(event);
        });
        return event.defaultPrevented;
      };
      /** A finger's touch at `y`, on `target`, which the touch stays with even once it is gone. */
      const touch = (type: string, target: Element, y = 0, x = 0): boolean => {
        const event = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', {
          value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }],
        });
        act(() => {
          target.dispatchEvent(event);
        });
        return event.defaultPrevented;
      };
      const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
      const fanT = () =>
        parseFloat(group.style.getPropertyValue('--str-agents__fan-t'));
      return { ...view, expanded, fanT, group, scroller, touch, wait, wheel };
    };
    const timers = () =>
      vi.useFakeTimers({
        toFake: [
          'setTimeout',
          'clearTimeout',
          'requestAnimationFrame',
          'cancelAnimationFrame',
        ],
      });

    it('flies the cards out as it goes, and on into the list once let go past a third', () => {
      timers();
      try {
        const { expanded, fanT, group, wait, wheel } = scrolled();
        // The scroll works the cards rather than the conversation.
        expect(wheel(60)).toBe(true);
        expect(wheel(40)).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        // Laid out as the list, though it isn't open yet.
        expect(group.hasAttribute('data-open')).toBe(true);
        wait(100);
        // Catching up with where the scroll has taken it, 100 of 240px of a 460ms fly-out, and no
        // further.
        expect(fanT()).toBeGreaterThan(100);
        expect(fanT()).toBeLessThanOrEqual(460 * (100 / 240) + 0.5);
        expect(expanded).toEqual([]);

        // Let go past a third: it plays on to the end, and the list is open.
        wait(1000);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(true);
        // In place already, the cards don't rise again, and nothing is left on the group.
        expect(group.hasAttribute('data-flown')).toBe(true);
        expect(group.style.getPropertyValue('--str-agents__fan-t')).toBe('');
        expect(group.style.height).toBe('');
        expect(expanded).toEqual([true]);
        // A scroll doesn't take focus.
        expect(document.activeElement).toBe(document.body);
      } finally {
        vi.useRealTimers();
      }
    });

    it('flies the cards on into the list from a single notch of the wheel, once it pauses', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        // A notch of a mouse wheel on macOS goes only a few pixels.
        expect(wheel(4)).toBe(true);
        wait(40);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        expect(expanded).toEqual([]);
        // A short pause is let go: the fly-out plays on at the pace of a press on the stack.
        wait(100);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        wait(600);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(group.hasAttribute('data-flown')).toBe(true);
        expect(expanded).toEqual([true]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('flies the cards back onto the stack from a single notch of the wheel at the top', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        click(front(group));
        expect(wheel(-4)).toBe(true);
        wait(40);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        wait(1000);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(expanded).toEqual([true, false]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps a short trackpad scroll back, a stream of small events, in the list', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        click(front(group));
        for (let i = 0; i < 5; i += 1) {
          expect(wheel(-4)).toBe(true);
          wait(16);
        }
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(expanded).toEqual([true]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('stays on the stack once a scroll comes back to where it started', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        expect(wheel(60)).toBe(true);
        expect(wheel(-60)).toBe(true);
        wait(1000);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(group.style.height).toBe('');
        expect(expanded).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('flies the cards back up at the top of the conversation, staying open short of a third', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        click(front(group));
        expect(expanded).toEqual([true]);

        // A trackpad's scroll, a stream of events.
        expect(wheel(-30)).toBe(true);
        wait(16);
        expect(wheel(-30)).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(group.hasAttribute('data-flown')).toBe(true);
        expect(expanded).toEqual([true]);

        expect(wheel(-100)).toBe(true);
        wait(1000);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(group.hasAttribute('data-flown')).toBe(false);
        expect(expanded).toEqual([true, false]);
      } finally {
        vi.useRealTimers();
      }
    });

    describe('while the last scroll runs on', () => {
      /** Runs `play` on the scrolled deck, with the clock held. */
      const onClock = (play: (view: ReturnType<typeof scrolled>) => void) => {
        timers();
        try {
          play(scrolled());
        } finally {
          vi.useRealTimers();
        }
      };
      /** A swipe on a trackpad: events a frame apart, then its momentum, slower and slower. */
      const swipe = (
        { wait, wheel }: ReturnType<typeof scrolled>,
        by: number,
        momentum: number,
      ) => {
        for (let i = 0; i < 10; i += 1) {
          wheel(by);
          wait(16);
        }
        for (let i = 0; i < momentum; i += 1) {
          wheel(by * 0.94 ** (i + 1));
          wait(16);
        }
      };

      it('takes a swipe the other way once the cards have landed', () => {
        onClock((view) => {
          const { expanded, wait } = view;
          swipe(view, 40, 45);
          expect(expanded).toEqual([true]);
          swipe(view, -40, 45);
          expect(expanded).toEqual([true, false]);
          swipe(view, 40, 45);
          wait(1000);
          expect(expanded).toEqual([true, false, true]);
        });
      });

      it('takes another swipe up once the list has reached its top', () => {
        onClock((view) => {
          const { expanded, group, scroller, wait } = view;
          click(front(group));
          scroller.scrollTop = 60;
          swipe(view, -40, 5);
          scroller.scrollTop = 0;
          // The rest of the scroll that brought it there is not one to close it.
          for (let i = 6; i < 30; i += 1) {
            view.wheel(-40 * 0.94 ** i);
            wait(16);
          }
          expect(expanded).toEqual([true]);
          swipe(view, -40, 20);
          wait(1000);
          expect(expanded).toEqual([true, false]);
        });
      });

      it('takes a swipe that starts a pixel the wrong way', () => {
        onClock((view) => {
          const { expanded, wait, wheel } = view;
          wheel(-1);
          wait(16);
          swipe(view, 30, 20);
          wait(1000);
          expect(expanded).toEqual([true]);
          wheel(1);
          wait(16);
          swipe(view, -30, 20);
          wait(1000);
          expect(expanded).toEqual([true, false]);
        });
      });

      it('stays in the list as a swipe ends a pixel the other way', () => {
        onClock((view) => {
          const { expanded, group, wait, wheel } = view;
          swipe(view, 40, 45);
          wheel(-1);
          wait(1000);
          expect(group.hasAttribute('data-open')).toBe(true);
          expect(expanded).toEqual([true]);
        });
      });

      it('turns the cards around on a notch, or a swipe, the other way as they fly', () => {
        onClock(({ expanded, group, wait, wheel }) => {
          wheel(4);
          wait(200);
          expect(group.hasAttribute('data-scrubbing')).toBe(true);
          wheel(-4);
          wait(1000);
          expect(group.hasAttribute('data-open')).toBe(false);
          expect(expanded).toEqual([]);

          wheel(4);
          wait(200);
          wheel(-50);
          wait(16);
          wheel(-50);
          wait(1000);
          expect(group.hasAttribute('data-open')).toBe(false);
          expect(expanded).toEqual([]);

          wheel(4);
          wait(1000);
          wheel(-4);
          wait(200);
          wheel(4);
          wait(1000);
          expect(group.hasAttribute('data-open')).toBe(true);
          expect(expanded).toEqual([true]);
        });
      });
    });

    it('leaves the conversation to scroll: a pinch, sideways, on past the open list, and back up short of its top', () => {
      timers();
      try {
        const { group, scroller, wait, wheel } = scrolled();
        expect(wheel(80, { ctrlKey: true })).toBe(false);
        expect(wheel(10, { deltaX: 80 })).toBe(false);
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(false);

        click(front(group));
        expect(wheel(120)).toBe(false);
        wait(1000);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);

        // Scrolled down, a scroll back up is the conversation's, even as it reaches the top.
        Object.defineProperty(scroller, 'scrollTop', {
          configurable: true,
          value: 200,
        });
        expect(wheel(-100)).toBe(false);
        Object.defineProperty(scroller, 'scrollTop', {
          configurable: true,
          value: 0,
        });
        expect(wheel(-100)).toBe(false);
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        // A new scroll, started at the top, flies them back.
        expect(wheel(-100)).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('flies the cards out under a swipe up that starts on the stack, following the finger', () => {
      timers();
      try {
        const { expanded, fanT, group, touch, wait } = scrolled();
        const card = front(group);
        touch('touchstart', card, 300);
        // Within what a finger moves in a tap, the stack stays, and the page isn't scrolled.
        expect(touch('touchmove', card, 296)).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(touch('touchmove', card, 250)).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        // The card it started on went with the stack, and the finger still leads.
        expect(card.isConnected).toBe(false);
        expect(touch('touchmove', card, 180)).toBe(true);
        wait(1000);
        expect(fanT()).toBeCloseTo(460 * (120 / 240), 0);
        expect(expanded).toEqual([]);
        touch('touchend', card);
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(group.hasAttribute('data-flown')).toBe(true);
        expect(expanded).toEqual([true]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('flies the cards back under a swipe down at the top, onto the stack past a third', () => {
      timers();
      try {
        const { expanded, group, scroller, touch, wait } = scrolled();
        const swipe = (by: number, x = 0) => {
          touch('touchstart', scroller, 100);
          const taken = touch('touchmove', scroller, 100 + by, x);
          touch('touchend', scroller);
          wait(1000);
          return taken;
        };
        click(front(group));
        // Up, or sideways, is the page's.
        expect(swipe(-60)).toBe(false);
        expect(swipe(10, 80)).toBe(false);
        expect(swipe(60)).toBe(true);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(swipe(100)).toBe(true);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(expanded).toEqual([true, false]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('stops where it is as Escape closes the list', () => {
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        click(front(group));
        wheel(-40);
        wait(50);
        expect(group.hasAttribute('data-scrubbing')).toBe(true);
        keyDown(front(group), { key: 'Escape' });
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(group.style.getPropertyValue('--str-agents__fan-t')).toBe('');
        expect(group.style.height).toBe('');
        wait(1000);
        expect(expanded).toEqual([true, false]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('opens at once under reduced motion, and closes once a scroll back goes a third of the way', () => {
      const matchMedia = reduce();
      timers();
      try {
        const { expanded, group, wait, wheel } = scrolled();
        expect(wheel(4)).toBe(true);
        expect(group.hasAttribute('data-open')).toBe(true);
        expect(group.hasAttribute('data-scrubbing')).toBe(false);
        wait(1000);
        expect(wheel(-40)).toBe(true);
        expect(group.hasAttribute('data-open')).toBe(true);
        wheel(-50);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(expanded).toEqual([true, false]);
        wait(1000);
        // A single notch back closes it too, once the wheel stays still.
        wheel(4);
        wait(1000);
        expect(group.hasAttribute('data-open')).toBe(true);
        wheel(-4);
        expect(group.hasAttribute('data-open')).toBe(true);
        wait(100);
        expect(group.hasAttribute('data-open')).toBe(false);
        expect(expanded).toEqual([true, false, true, false]);
      } finally {
        vi.useRealTimers();
        matchMedia.mockRestore();
      }
    });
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

  it('keeps in reach of Tab only the button of the card the arrow keys are on', () => {
    const { container } = render(
      <SuggestionCardDeck
        onSuggestionSend={() => undefined}
        onSuggestionTap={() => undefined}
        suggestions={[
          { title: "What's on my calendar?", actionTitle: 'Check my calendar' },
          { title: 'Plan my day', actionTitle: 'Plan it' },
        ]}
      />,
    );
    const inReach = () =>
      [
        ...container.querySelectorAll<HTMLButtonElement>(
          '.str-agents__suggestions__action',
        ),
      ].map((button) => button.tabIndex);
    click(front(container));
    expect(inReach()).toEqual([0, -1]);
    keyDown(front(container), { key: 'ArrowDown' });
    expect(inReach()).toEqual([-1, 0]);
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
