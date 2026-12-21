import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TaskPlans, Tools, UserQuestions } from '../src/index.js';
import { ToolCallContext } from '../src/tools/context.js';

const call = (id: string, turnId = 't1') => new ToolCallContext({ id, turnId });
const live = () => new AbortController().signal;

describe('UserQuestions', () => {
  it('waits for the answer to its question and tells the agent what the person picked', async () => {
    const questions = new UserQuestions();
    const tools = new Tools().register(questions.tool());
    const answer = tools.call(
      'ask_user',
      JSON.stringify({
        question: 'Which airport?',
        kind: 'single_choice',
        options: ['SKP', 'OHD'],
      }),
      live(),
      call('c1'),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(questions.state.getLatestValue().asked['c1'], {
      callId: 'c1',
      toolName: 'ask_user',
      question: {
        question: 'Which airport?',
        kind: 'single_choice',
        options: ['SKP', 'OHD'],
        allowSkip: true,
      },
      answer: undefined,
      expired: false,
    });

    questions.answer('c1', {
      skipped: false,
      choices: ['OHD'],
      text: undefined,
    });

    assert.equal(await answer, 'The person answered: OHD');
    assert.deepEqual(questions.state.getLatestValue().asked['c1']?.answer, {
      skipped: false,
      choices: ['OHD'],
      text: undefined,
    });
  });

  it('tells the agent a question was skipped, and asks choices with none in words', async () => {
    const questions = new UserQuestions();
    const tools = new Tools().register(questions.tool());
    const answer = tools.call(
      'ask_user',
      JSON.stringify({ question: 'Anything else?', kind: 'multiple_choice' }),
      live(),
      call('c2'),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      questions.state.getLatestValue().asked['c2']?.question.kind,
      'text',
    );
    questions.skip('c2');
    assert.match(String(await answer), /skipped/);
  });

  it('stops waiting when the call is cancelled, marking the question expired', async () => {
    const questions = new UserQuestions();
    const tools = new Tools().register(questions.tool());
    const cancel = new AbortController();
    const answer = tools.call(
      'ask_user',
      JSON.stringify({ question: 'Which day?', kind: 'text' }),
      cancel.signal,
      call('c3'),
    );
    await new Promise((resolve) => setImmediate(resolve));
    cancel.abort();
    await assert.rejects(answer);
    assert.equal(questions.state.getLatestValue().asked['c3']?.expired, true);
    questions.answer('c3', { skipped: true });
    assert.equal(
      questions.state.getLatestValue().asked['c3']?.answer,
      undefined,
    );
  });
});

describe('TaskPlans', () => {
  it("keeps each turn's latest plan, its steps as the agent wrote them", async () => {
    const plans = new TaskPlans();
    const tools = new Tools().register(plans.tool());
    await tools.call(
      'update_plan',
      JSON.stringify({
        items: [
          { title: 'Find flights', status: 'in_progress' },
          { title: 'Book', status: 'pending' },
        ],
      }),
      live(),
      call('p1'),
    );
    await tools.call(
      'update_plan',
      JSON.stringify({
        items: [
          { title: 'Find flights', status: 'done' },
          { title: 'Book', status: 'whatever' },
          { status: 'done' },
        ],
      }),
      live(),
      call('p2'),
    );
    const { latest, plans: written } = plans.state.getLatestValue();
    assert.equal(latest['t1'], 'p2');
    assert.deepEqual(written['p2']?.items, [
      { title: 'Find flights', status: 'done' },
      { title: 'Book', status: 'pending' },
    ]);
    assert.equal(written['p1']?.items[0]?.status, 'in_progress');
  });
});
