import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { aiMessageOf } from '../src/chat/messages/read.js';
import { TurnMessages } from '../src/chat/turn-messages.js';
import type { Turn } from '../src/session/conversation.js';

type Reading = Parameters<typeof aiMessageOf>[1];

const turnIdsOf = (fields: Record<string, unknown>) =>
  aiMessageOf(Object.assign({ id: 'm1' }, fields), {
    agentId: 'agent',
    isTurn: false,
  } as unknown as Reading).turnIds;

describe('the turns a reply was written in', () => {
  it("reads the turn of a channel's reply, wherever the router wrote it", () => {
    assert.deepEqual(
      turnIdsOf({ custom: { ai_generated: true, turn_id: 't1' } }),
      ['t1'],
    );
    assert.deepEqual(
      turnIdsOf({ ai_generated: true, support_runtime: { turn_id: 't1' } }),
      ['t1'],
    );
  });

  it('has none for a reply that names none, and for what the person wrote', () => {
    assert.equal(turnIdsOf({ ai_generated: true }), undefined);
    assert.equal(turnIdsOf({ turn_id: 't1' }), undefined);
  });

  it("has every turn of an incognito session's reply", () => {
    const turn = (id: string, speaker: Turn['speaker']) =>
      ({ id, speaker, text: id, at: 0, done: true }) as unknown as Turn;
    const [, reply] = new TurnMessages('person', () => undefined).messages({
      turns: [
        turn('q1', 'participant'),
        turn('t1', 'agent'),
        turn('t2', 'agent'),
      ],
      toolCalls: new Map(),
      approvals: [],
      connection: { kind: 'open' },
    } as unknown as Parameters<TurnMessages['messages']>[0]);
    assert.deepEqual(turnIdsOf(reply!), ['t1', 't2']);
  });
});
