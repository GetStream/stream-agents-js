import { RouterError } from '@stream-io/stream-agents';
import { describe, expect, it } from 'vitest';

import { SessionErrorState, SuggestionsView } from '../src/index.js';
import { byLabel, click, keyDown, queryByLabel, render } from './render.js';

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

  it('stacks several, bringing the next to the front with its arrows or the arrow keys', () => {
    const asked: string[] = [];
    const { container } = render(
      <SuggestionsView
        onSuggestionTap={(prompt) => asked.push(prompt)}
        suggestions={['Plan my day', 'Summarise my inbox', 'Draft a reply']}
      />,
    );
    const group = container.querySelector('.str-agents__suggestions')!;
    expect(group.getAttribute('data-count')).toBe('3');
    expect(front(container).getAttribute('aria-label')).toBe(
      'Plan my day, 1 of 3',
    );

    click(byLabel(container, 'Next suggestion'));
    expect(front(container).textContent).toBe('Summarise my inbox');
    click(byLabel(container, 'Previous suggestion'));
    click(byLabel(container, 'Previous suggestion'));
    expect(front(container).textContent).toBe('Draft a reply');

    const card = front(container);
    card.focus();
    keyDown(card, { key: 'ArrowRight' });
    expect(front(container).textContent).toBe('Plan my day');
    // The same card, still focused, so the arrow keys keep turning the deck.
    expect(front(container)).toBe(card);
    expect(document.activeElement).toBe(card);
    keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight' });
    expect(front(container).textContent).toBe('Summarise my inbox');
    keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });

    click(front(container));
    expect(asked).toEqual(['Plan my day']);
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
