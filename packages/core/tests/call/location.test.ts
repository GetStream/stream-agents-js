import assert from 'node:assert/strict';
import { describe } from 'node:test';

import { scenario, SVJS, useFakeClock, watchRequests } from './harness.js';

/*
 * The location hint: a HEAD to the hint URL, whose `X-Amz-Cf-Pop` names the CloudFront POP
 * the device reached; its first three letters go to the coordinator as `location`.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

/**
 * What stream-video-js sends when no hint could be had: `'ERR'`
 * (coordinator/connection/location.ts:11, 20, 25). The brief said `'auto'`; that is open
 * question 2 in tests/call/README.md, and this constant is the one line to change.
 */
const LOCATION_FALLBACK = 'ERR';

describe('location hint', () => {
  scenario(
    'sends the first three letters of X-Amz-Cf-Pop as the location',
    [
      `${SVJS} coordinator/connection/location.ts:16-22 (HEAD, x-amz-cf-pop, substring(0, 3))`,
    ],
    async ({ fake, call }) => {
      fake.hintPop = 'FRA56-P4';
      await call.join({ create: true });
      assert.deepEqual(
        fake.hints.map((h) => h.method),
        ['HEAD'],
      );
      assert.equal(fake.joins[0]?.body.location, 'FRA');
    },
  );

  scenario(
    'asks three times when the header is missing, then sends the fallback',
    [
      `${SVJS} coordinator/connection/location.ts:6, 10-29 (maxAttempts 3, retried while 'ERR')`,
    ],
    async ({ fake, call }) => {
      fake.hintPop = undefined;
      await call.join({ create: true });
      assert.equal(fake.hints.length, 3);
      assert.equal(fake.joins[0]?.body.location, LOCATION_FALLBACK);
    },
  );

  scenario(
    'gives each attempt 2 s before aborting it and trying again',
    [
      `${SVJS} coordinator/connection/location.ts:5, 13-14, 26-28 (timeout 2000 ms per attempt)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      const sentAt = watchRequests(t, '/hint');
      fake.hintDelayMs = 60_000; // never answers within the test
      const joined = call.join({ create: true });
      await fake.waitFor(() => fake.hints.length === 1, 'hint #1');
      await clock.advance(1900);
      assert.equal(sentAt.length, 1, 'not retried before 2 s');
      await clock.advance(200);
      await fake.waitFor(() => fake.hints.length === 2, 'hint #2');
      await clock.advance(2000);
      await fake.waitFor(() => fake.hints.length === 3, 'hint #3');
      assert.equal(
        fake.joins.length,
        0,
        'no join before the third attempt ends',
      );
      await clock.advance(2000);
      await fake.waitForJoin();
      assert.equal(fake.joins[0]?.body.location, LOCATION_FALLBACK);
      assert.deepEqual(
        sentAt.map((at) => at - (sentAt[0] ?? 0)),
        [0, 2000, 4000],
      );
      fake.hintDelayMs = 0;
      await joined;
    },
  );

  scenario(
    'uses an answer that came after a failed attempt',
    [
      `${SVJS} coordinator/connection/location.ts:29 (stops once an attempt is not 'ERR')`,
    ],
    async ({ fake, call }) => {
      fake.hintPopFor = (request) => (request === 1 ? undefined : 'LHR50-C1');
      await call.join({ create: true });
      assert.equal(fake.hints.length, 2);
      assert.equal(fake.joins[0]?.body.location, 'LHR');
    },
  );
});
