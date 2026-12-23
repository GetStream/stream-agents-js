import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { RouterError, SocketClosedError } from '../src/index.js';
import { Consents } from '../src/session/consent.js';
import type { Frame } from '../src/socket/socket.js';

/** A session's socket: what was written into it, and whether it takes more. */
class TestSocket {
  open = true;
  /** Whether it refuses a write while it still says it is open, as one that is closing does. */
  closing = false;
  readonly sent: string[] = [];

  send(frame: Frame): void {
    if (this.closing) {
      throw new SocketClosedError();
    }
    this.sent.push(String(frame['authorization_id']));
  }
}

const REFUSED: Frame = {
  type: 'error',
  error: 'no consent waits for this confirmation',
  error_type: 'invalid_request',
  context: 'consent',
};
const connected = (id: string): Frame => ({
  type: 'consent_confirmed',
  authorization_id: id,
  status: 'connected',
});
const confirmation = (id: string) => ({
  authorizationId: id,
  confirmationCode: `code-of-${id}`,
});

/** How `promise` stands now: what it resolved with, what it rejected with, or pending. */
async function standing(promise: Promise<unknown>): Promise<unknown> {
  await Promise.resolve();
  return Promise.race([
    promise.catch((error: unknown) => error),
    Promise.resolve()
      .then(() => undefined)
      .then(() => undefined)
      .then(() => 'pending'),
  ]);
}

describe('Consents', () => {
  let consents: Consents;
  let first: TestSocket;
  let second: TestSocket;

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
    consents = new Consents();
    first = new TestSocket();
    second = new TestSocket();
  });
  afterEach(() => mock.timers.reset());

  /** The first socket drops, and `second` comes back in its place. */
  const comeBack = () => {
    first.open = false;
    consents.send(second);
  };

  it('waits for how the first copy ends when the copy sent again is refused', async () => {
    const confirming = consents.confirm(confirmation('auth_1'), first);
    comeBack();
    assert.deepEqual(second.sent, ['auth_1']);

    consents.take(REFUSED, second);
    assert.equal(await standing(confirming), 'pending');
    consents.take(connected('auth_1'), second);

    assert.equal(await confirming, 'connected');
  });

  it('fails one refused after it was sent again once nothing says it connected', async () => {
    const confirming = consents.confirm(confirmation('auth_1'), first);
    const next = consents.confirm(confirmation('auth_2'), first);
    comeBack();
    consents.take(REFUSED, second);

    mock.timers.tick(10_000);

    assert.ok((await standing(confirming)) instanceof RouterError);
    assert.deepEqual(second.sent, ['auth_1', 'auth_2']);
    consents.take(connected('auth_2'), second);
    assert.equal(await next, 'connected');
  });

  it('leaves the next one alone when the copy sent again is refused late', async () => {
    const written = consents.confirm(confirmation('auth_1'), first);
    const next = consents.confirm(confirmation('auth_2'), first);
    comeBack();
    // What was missed is replayed first, and only then is the second copy answered.
    consents.take(connected('auth_1'), second);
    assert.equal(await written, 'connected');
    assert.deepEqual(second.sent, ['auth_1', 'auth_2']);

    consents.take(REFUSED, second);
    assert.equal(await standing(next), 'pending');
    consents.take(connected('auth_2'), second);

    assert.equal(await next, 'connected');
  });

  it('fails the next one at once on a refusal of its own after the late one', async () => {
    void consents.confirm(confirmation('auth_1'), first);
    const next = consents.confirm(confirmation('auth_2'), first);
    comeBack();
    consents.take(connected('auth_1'), second);

    consents.take(REFUSED, second);
    consents.take(REFUSED, second);

    assert.ok((await standing(next)) instanceof RouterError);
  });

  it('leaves the next one alone when the one before failed with its last copy unanswered', async () => {
    const confirming = consents.confirm(confirmation('auth_1'), first);
    const next = consents.confirm(confirmation('auth_2'), first);
    comeBack();
    consents.take(REFUSED, second);
    second.open = false;
    const third = new TestSocket();
    consents.send(third);

    mock.timers.tick(10_000);
    assert.ok((await standing(confirming)) instanceof RouterError);
    assert.deepEqual(third.sent, ['auth_1', 'auth_2']);

    // The answer to the copy of the first one that the third socket carried.
    consents.take(REFUSED, third);
    assert.equal(await standing(next), 'pending');
    consents.take(connected('auth_2'), third);

    assert.equal(await next, 'connected');
  });

  it('sends one that a closing socket would not take on the next socket', async () => {
    first.closing = true;
    const confirming = consents.confirm(confirmation('auth_1'), first);
    const next = consents.confirm(confirmation('auth_2'), first);
    assert.equal(await standing(confirming), 'pending');

    comeBack();
    assert.deepEqual(second.sent, ['auth_1']);
    consents.take(connected('auth_1'), second);
    consents.take(connected('auth_2'), second);

    assert.deepEqual(
      [await confirming, await next],
      ['connected', 'connected'],
    );
  });

  it('keeps reading when the socket closes under the one after', () => {
    void consents.confirm(confirmation('auth_1'), first);
    void consents.confirm(confirmation('auth_2'), first);
    first.closing = true;

    consents.take(connected('auth_1'), first);

    comeBack();
    assert.deepEqual(second.sent, ['auth_2']);
  });

  it('leaves no timer behind when the session ends', async () => {
    const confirming = consents.confirm(confirmation('auth_1'), first);
    comeBack();
    consents.take(REFUSED, second);

    consents.end(new SocketClosedError('the conversation has ended'));

    assert.ok((await standing(confirming)) instanceof SocketClosedError);
    mock.timers.tick(10_000);
    assert.deepEqual(second.sent, ['auth_1']);
  });
});
