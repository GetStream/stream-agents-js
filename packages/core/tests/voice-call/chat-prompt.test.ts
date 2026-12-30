import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Turn } from '../../src/index.js';
import { chatPromptOf } from '../../src/voice/chat-prompt.js';

const NONE: ReadonlySet<string> = new Set();

const a2ui = (...components: Record<string, unknown>[]) =>
  [
    { createSurface: { surfaceId: 's', catalogId: 'c' } },
    { updateComponents: { surfaceId: 's', components } },
  ]
    .map((message) => JSON.stringify(message, null, 2))
    .join('\n');

const agent = (id: string, content?: string, format = 'a2ui'): Turn => ({
  id,
  speaker: 'agent',
  text: 'Here you go.',
  at: 1,
  ...(content === undefined
    ? {}
    : { ui: { format, status: 'complete' as const, content } }),
});

const person = (id: string, interim = false): Turn => ({
  id,
  speaker: 'participant',
  text: 'The second one',
  at: 1,
  ...(interim ? { interim } : {}),
});

const picker = (...labels: string[]) => ({
  id: 'p',
  component: 'ChoicePicker',
  options: labels.map((label) => ({ label, value: label })),
});

describe('what waits in the chat on a call', () => {
  it("counts a picker's options, or else the buttons", () => {
    assert.deepEqual(
      chatPromptOf([agent('a1', a2ui(picker('a', 'b', 'c')))], NONE, undefined),
      { turnId: 'a1', count: 1, options: 3 },
    );
    const buttons = a2ui(
      { id: 'root', component: 'Column', children: ['b1', 'b2'] },
      { id: 'b1', component: 'Button' },
      { id: 'b2', component: 'Button' },
    );
    assert.equal(
      chatPromptOf([agent('a1', buttons)], NONE, undefined)?.options,
      2,
    );
  });

  it('gives no number of options where several things are asked', () => {
    const styles = { ...picker('a', 'b'), id: 'styles' };
    assert.equal(
      chatPromptOf(
        [agent('a1', a2ui(picker('a', 'b', 'c'), styles))],
        NONE,
        undefined,
      )?.options,
      undefined,
    );
  });

  it('leaves the options out where the UI does not say how many show', () => {
    const repeated = a2ui(
      {
        id: 'root',
        component: 'List',
        children: { componentId: 'b1', path: '/places' },
      },
      { id: 'b1', component: 'Button' },
    );
    for (const turn of [
      agent('a1', repeated),
      agent('a1', a2ui({ id: 'root', component: 'Map' })),
      agent('a1', 'root = Card()', 'openui'),
      agent('a1', 'not JSON'),
    ]) {
      assert.deepEqual(chatPromptOf([turn], NONE, undefined), {
        turnId: 'a1',
        count: 1,
        options: undefined,
      });
    }
  });

  it('waits until the person answers, not while they are only being heard', () => {
    const turns = [agent('a1', a2ui(picker('a')))];
    assert.ok(chatPromptOf([...turns, person('p1', true)], NONE, undefined));
    assert.equal(
      chatPromptOf([...turns, person('p1')], NONE, undefined),
      undefined,
    );
  });

  it('leaves out what was there before the call or was seen, and UI still being written', () => {
    const ui = a2ui(picker('a', 'b'));
    const written = agent('a1', ui);
    assert.equal(
      chatPromptOf([written], new Set(['a1']), undefined),
      undefined,
    );
    assert.equal(chatPromptOf([written], NONE, 'a1'), undefined);
    assert.deepEqual(
      chatPromptOf([written, agent('a2'), agent('a3', ui)], NONE, 'a1'),
      { turnId: 'a3', count: 1, options: 2 },
    );
    assert.equal(
      chatPromptOf([written, agent('a2'), agent('a3', ui)], NONE, undefined)
        ?.count,
      2,
    );
    assert.equal(
      chatPromptOf(
        [
          {
            ...written,
            ui: { format: 'a2ui', status: 'streaming', content: ui },
          },
        ],
        NONE,
        undefined,
      ),
      undefined,
    );
  });
});
