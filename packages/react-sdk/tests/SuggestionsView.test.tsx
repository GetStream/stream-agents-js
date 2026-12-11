import { RouterError } from '@stream-io/stream-agents';
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import { SessionErrorState, SuggestionsView } from '../src/index.js';
import { click, keyDown, queryByLabel, render } from './render.js';

const front = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>('.str-agents__suggestions__item')!;

describe('SuggestionsView', () => {
  it('shows a card with its icon, title and line, and asks what it says to ask', () => {
    const asked: string[] = [];
    const { container } = render(
      <SuggestionsView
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
      <SuggestionsView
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

  it('stacks several, with only the front card in reach, and opens into all of them under the pointer', () => {
    const { asked, cards, group } = setUp();
    expect(group.getAttribute('data-count')).toBe('3');
    expect(group.hasAttribute('data-open')).toBe(false);
    expect(cards().map((card) => card.getAttribute('data-depth'))).toEqual([
      '0',
      '1',
      '2',
    ]);
    expect(cards()[1]!.getAttribute('aria-hidden')).toBe('true');
    expect(cards()[1]!.tabIndex).toBe(-1);

    pointer(group, 'pointerover', 'mouse');
    expect(group.hasAttribute('data-open')).toBe(true);
    // It keeps the stack's height, so what is around it stays where it is.
    expect(group.style.height).not.toBe('');
    expect(cards().every((card) => !card.hasAttribute('data-depth'))).toBe(
      true,
    );

    pointer(cards()[1]!, 'pointerdown', 'mouse');
    click(cards()[1]!);
    expect(asked).toEqual(['Summarise my inbox']);
    expect(group.hasAttribute('data-open')).toBe(false);
    expect(group.style.height).toBe('');
  });

  it('opens on a first tap, asks on the next, and closes on a tap beside it', () => {
    const { asked, cards, group } = setUp();
    pointer(cards()[0]!, 'pointerdown', 'touch');
    click(cards()[0]!);
    expect(asked).toEqual([]);
    expect(group.hasAttribute('data-open')).toBe(true);

    pointer(document.body, 'pointerdown', 'touch');
    expect(group.hasAttribute('data-open')).toBe(false);

    pointer(cards()[0]!, 'pointerdown', 'touch');
    click(cards()[0]!);
    pointer(cards()[2]!, 'pointerdown', 'touch');
    click(cards()[2]!);
    expect(asked).toEqual(['Draft a reply']);
  });

  it('opens as the keyboard reaches it, and closes on Escape', () => {
    const { cards, group } = setUp();
    act(() => cards()[0]!.focus());
    expect(group.hasAttribute('data-open')).toBe(true);
    expect(cards()[1]!.tabIndex).toBe(0);
    keyDown(cards()[0]!, { key: 'Escape' });
    expect(group.hasAttribute('data-open')).toBe(false);
  });
  it('still opens for the keyboard after a press that ended in no click, such as a scroll', () => {
    const { cards, group } = setUp();
    pointer(cards()[0]!, 'pointerdown', 'touch');
    pointer(cards()[0]!, 'pointercancel', 'touch');
    act(() => cards()[0]!.focus());
    expect(group.hasAttribute('data-open')).toBe(true);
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
