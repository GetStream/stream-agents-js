import { TaskPlans, UserQuestions } from '@stream-io/stream-agents';
import { previewMessage } from '@stream-io/stream-agents/chat';
import { act } from 'react';
import { describe, expect, it } from 'vitest';

import {
  AgentTaskList,
  AIMessagePartView,
  ComponentFactoryProvider,
  NeedsInputCard,
  taskPlanViews,
  userQuestionViews,
} from '../src/index.js';
import { approval, toolCall } from './fixtures.js';
import { buttonsNamed, click, render, typeInto } from './render.js';

const actions = {
  onDecideTool: undefined,
  onConnectTool: undefined,
  onDeclineAuthorization: undefined,
  onRetryAuthorization: undefined,
};
const message = previewMessage({ id: 'r1', role: 'assistant', text: '' });

describe('NeedsInputCard', () => {
  it('answers a single choice with a press on it', () => {
    const answers: unknown[] = [];
    const { container } = render(
      <NeedsInputCard
        onAnswer={(answer) => answers.push(answer)}
        question={{
          question: 'Which airport?',
          kind: 'single_choice',
          options: ['SKP', 'OHD'],
          allowSkip: true,
        }}
      />,
    );
    expect(container.textContent).toContain('Needs your input');
    click(buttonsNamed(container, 'OHD')[0]!);
    expect(answers).toEqual([
      { skipped: false, choices: ['OHD'], text: undefined },
    ]);
  });

  it('answers several choices once sent, and words once written', () => {
    const answers: unknown[] = [];
    const { container } = render(
      <NeedsInputCard
        onAnswer={(answer) => answers.push(answer)}
        question={{
          question: 'Which days?',
          kind: 'multiple_choice',
          options: ['Mon', 'Tue', 'Wed'],
          allowSkip: false,
        }}
      />,
    );
    expect(buttonsNamed(container, 'Skip')).toEqual([]);
    const send = buttonsNamed(container, 'Send')[0]!;
    expect(send).toHaveProperty('disabled', true);
    click(buttonsNamed(container, 'Mon')[0]!);
    click(buttonsNamed(container, 'Wed')[0]!);
    expect(
      buttonsNamed(container, 'Wed')[0]!.getAttribute('aria-pressed'),
    ).toBe('true');
    click(send);
    expect(answers).toEqual([
      { skipped: false, choices: ['Mon', 'Wed'], text: undefined },
    ]);

    const { container: words } = render(
      <NeedsInputCard
        onAnswer={(answer) => answers.push(answer)}
        question={{
          question: 'Anything to add?',
          kind: 'text',
          options: [],
          allowSkip: true,
        }}
      />,
    );
    typeInto(words.querySelector('textarea')!, '  Window seat ');
    click(buttonsNamed(words, 'Send')[0]!);
    expect(answers.at(-1)).toEqual({
      skipped: false,
      choices: [],
      text: 'Window seat',
    });
  });

  it('shows the answer given, or that it was skipped, instead of the form', () => {
    const question = {
      question: 'Which airport?',
      kind: 'single_choice' as const,
      options: ['SKP'],
      allowSkip: true,
    };
    const { container } = render(
      <NeedsInputCard
        answer={{ skipped: false, choices: ['SKP'], text: undefined }}
        onAnswer={() => undefined}
        question={question}
      />,
    );
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('You answered: SKP');

    const { container: skipped } = render(
      <NeedsInputCard
        answer={{ skipped: true }}
        onAnswer={() => undefined}
        question={question}
      />,
    );
    expect(skipped.textContent).toContain('You skipped this question.');
  });
});

describe('ToolViews', () => {
  it("shows a tool's own view in place of its row, and the row for a call it doesn't know", async () => {
    const questions = new UserQuestions();
    const tool = questions.tool();
    const asking = tool.run(
      { question: 'Which airport?', kind: 'single_choice', options: ['SKP'] },
      { id: 'q1', turnId: 't1', signal: new AbortController().signal } as never,
    );
    const call = toolCall({ id: 'q1', name: 'ask_user', title: 'Asking you' });
    const { container } = render(
      <ComponentFactoryProvider
        componentFactory={{ ToolViews: userQuestionViews(questions) }}
      >
        <AIMessagePartView
          actions={actions}
          message={message}
          part={{ type: 'tool', call }}
        />
        <AIMessagePartView
          actions={actions}
          message={message}
          part={{ type: 'tool', call: toolCall({ id: 'other' }) }}
        />
      </ComponentFactoryProvider>,
    );
    expect(container.querySelectorAll('.str-agents__needs-input')).toHaveLength(
      1,
    );
    expect(container.querySelectorAll('.str-agents__tool-call')).toHaveLength(
      1,
    );

    await act(async () => {
      click(buttonsNamed(container, 'SKP')[0]!);
      expect(await asking).toBe('The person answered: SKP');
    });
    expect(container.textContent).toContain('You answered: SKP');
  });

  it("shows only a turn's latest plan, as a checklist", async () => {
    const plans = new TaskPlans();
    const tool = plans.tool();
    const context = (id: string) =>
      ({ id, turnId: 't1', signal: new AbortController().signal }) as never;
    await tool.run(
      { items: [{ title: 'Find flights', status: 'in_progress' }] },
      context('p1'),
    );
    await tool.run(
      {
        items: [
          { title: 'Find flights', status: 'done' },
          { title: 'Book', status: 'in_progress' },
        ],
      },
      context('p2'),
    );
    const { container } = render(
      <ComponentFactoryProvider
        componentFactory={{ ToolViews: taskPlanViews(plans) }}
      >
        {['p1', 'p2'].map((id) => (
          <AIMessagePartView
            actions={actions}
            key={id}
            message={message}
            part={{ type: 'tool', call: toolCall({ id, name: 'update_plan' }) }}
          />
        ))}
      </ComponentFactoryProvider>,
    );
    const lists = container.querySelectorAll('.str-agents__task-list');
    expect(lists).toHaveLength(1);
    expect(
      [...lists[0]!.querySelectorAll('li')].map((item) =>
        item.getAttribute('data-status'),
      ),
    ).toEqual(['done', 'in_progress']);
    expect(lists[0]!.textContent).toContain('1 of 2 done');
  });
});

describe('AgentTaskList', () => {
  it('says how each step is going, for a screen reader too', () => {
    const { container } = render(
      <AgentTaskList
        items={[
          { title: 'Plan', status: 'done' },
          { title: 'Pack', status: 'skipped' },
          { title: 'Go', status: 'pending' },
        ]}
      />,
    );
    expect(
      [...container.querySelectorAll('.str-agents__visually-hidden')].map(
        (status) => status.textContent,
      ),
    ).toEqual(['Done', 'Skipped', 'Not started']);
  });
});

describe('ToolViews, kept in step', () => {
  const ask = (questions: UserQuestions, id: string) =>
    void Promise.resolve(
      questions.tool().run(
        {
          question: 'Which days?',
          kind: 'multiple_choice',
          options: ['Mon', 'Tue'],
        },
        { id, turnId: 't1', signal: new AbortController().signal } as never,
      ),
    ).catch(() => undefined);

  it('keeps what the person picked when the views are asked for again on each render', () => {
    const questions = new UserQuestions();
    ask(questions, 'q1');
    expect(userQuestionViews(questions)['ask_user']).toBe(
      userQuestionViews(questions)['ask_user'],
    );
    const view = () => (
      <ComponentFactoryProvider
        componentFactory={{ ToolViews: userQuestionViews(questions) }}
      >
        <AIMessagePartView
          actions={actions}
          message={message}
          part={{
            type: 'tool',
            call: toolCall({ id: 'q1', name: 'ask_user' }),
          }}
        />
      </ComponentFactoryProvider>
    );
    const { container, rerender } = render(view());
    click(buttonsNamed(container, 'Mon')[0]!);
    rerender(view());
    expect(
      buttonsNamed(container, 'Mon')[0]!.getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it("shows a finished call it didn't ask as a plain row, not the question still open", () => {
    const questions = new UserQuestions();
    ask(questions, 'q2');
    const { container } = render(
      <ComponentFactoryProvider
        componentFactory={{ ToolViews: userQuestionViews(questions) }}
      >
        <AIMessagePartView
          actions={actions}
          message={message}
          part={{
            type: 'tool',
            call: toolCall({
              id: 'old',
              name: 'ask_user',
              status: 'completed',
            }),
          }}
        />
        <AIMessagePartView
          actions={actions}
          message={message}
          part={{
            type: 'tool',
            call: toolCall({ id: 'q2', name: 'ask_user' }),
          }}
        />
      </ComponentFactoryProvider>,
    );
    expect(container.querySelectorAll('.str-agents__needs-input')).toHaveLength(
      1,
    );
    expect(container.querySelectorAll('.str-agents__tool-call')).toHaveLength(
      1,
    );
  });

  it("still shows the call's question before it runs under the tool's own view", () => {
    const decided: [string, boolean][] = [];
    const { container } = render(
      <ComponentFactoryProvider
        componentFactory={{
          ToolViews: { book: () => <p className="own-view">Booking</p> },
        }}
      >
        <AIMessagePartView
          actions={{
            ...actions,
            onDecideTool: (id, allowed) => decided.push([id, allowed]),
          }}
          message={message}
          part={{
            type: 'tool',
            call: toolCall({
              id: 'b1',
              name: 'book',
              status: 'awaiting_approval',
              approval: approval(),
            }),
          }}
        />
      </ComponentFactoryProvider>,
    );
    expect(container.querySelector('.own-view')).not.toBeNull();
    expect(container.textContent).toContain('Book the flight?');
  });
});
