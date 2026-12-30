import assert from 'node:assert/strict';
import { describe } from 'node:test';

import type { FakeStreamBackend, RpcCall } from '../helpers/fake-sfu.js';
import {
  joinAndPublish,
  scenario,
  SVJS,
  useFakeClock,
  watchRequests,
} from './harness.js';
import { PLATFORM_DETAILS } from './platform.js';

/*
 * Client stats and RTC traces (D7): SendStats on the schedule SfuStatsReporter keeps, with
 * the traces of the SFU client, the peer connections and the call, and one last report on
 * leave. Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

/** A trace record: [tag, tracer id, data, timestamp] (stats/rtc/types.ts:30, Tracer.ts:27-31). */
type TraceRecord = [string, string | null, unknown, number];

const traces = (call: RpcCall<'SendStats'>): TraceRecord[] =>
  JSON.parse(call.request.rtcStats) as TraceRecord[];

/** The `call.leaveReason` traces the reports carried. */
const leaveReasons = (calls: RpcCall<'SendStats'>[]) =>
  calls
    .flatMap(traces)
    .filter(([tag]) => tag === 'call.leaveReason')
    .map(([, , reason]) => reason);

/**
 * Moves the clock to each time in `due`, in ms after the join, and waits there for the report
 * sent then. The client skips a report while the one before is in flight, so the clock must not
 * run ahead of them.
 */
async function advanceThroughReports(
  fake: FakeStreamBackend,
  clock: ReturnType<typeof useFakeClock>,
  due: readonly number[],
): Promise<void> {
  // the connection time, sent right after the join
  await fake.waitForRpc('SendStats');
  let elapsed = 0;
  for (const [i, at] of due.entries()) {
    await clock.advance(at - elapsed);
    elapsed = at;
    await fake.waitForRpc('SendStats', i + 2);
  }
}

describe('stats', () => {
  scenario(
    'reports at 1.5, 4.5, 7.5 and 12.5 s after joining, then every reporting_interval_ms',
    [
      `${SVJS} stats/SfuStatsReporter.ts:228-253 (intervals 1500, 3000, 3000, 5000, then reporting_interval_ms)`,
      `${SVJS} Call.ts:2143-2153 (started with the join response's stats_options)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      const sentAt = watchRequests(t, '/SendStats');
      await call.join({ create: true });
      const joinedAt = fake.socket.received[0]?.at ?? 0;
      const due = [1500, 4500, 7500, 12500, 14500, 16500];
      await advanceThroughReports(fake, clock, due);
      await clock.advance(500);
      assert.deepEqual(
        sentAt.map((at) => at - joinedAt),
        [0, ...due], // the connection time first
      );
    },
    { fake: { reportingIntervalMs: 2000 } },
  );

  scenario(
    'reports the connection time once, right after the first join',
    [
      `${SVJS} Call.ts:1786-1791 (sendConnectionTime, not on reconnects)`,
      `${SVJS} stats/SfuStatsReporter.ts:90-97, 111-117 (telemetry connectionTimeSeconds)`,
    ],
    async ({ fake, call }) => {
      await call.join({ create: true });
      const first = await fake.waitForRpc('SendStats');
      assert.equal(
        first.request.telemetry?.data.oneofKind,
        'connectionTimeSeconds',
      );
      const telemetry = first.request.telemetry?.data;
      assert.ok(
        telemetry?.oneofKind === 'connectionTimeSeconds' &&
          telemetry.connectionTimeSeconds >= 0,
      );
    },
  );

  scenario(
    'fills SendStats with the SDK, the WebRTC version, the unified session and the device state',
    [
      `${SVJS} stats/SfuStatsReporter.ts:65-75, 179-189 (sendStats fields)`,
      `${SVJS} StreamSfuClient.ts:545-549 (sessionId added, not retried)`,
      'src/call/media-platform.ts (webrtcVersion and deviceState come from the platform)',
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      const join = fake.socket.requests('joinRequest')[0];
      const report = await fake.waitForRpc('SendStats');
      assert.ok(join);
      assert.ok(report.request.sdk, 'an SDK name');
      assert.ok(report.request.sdkVersion, 'an SDK version');
      assert.equal(
        report.request.webrtcVersion,
        PLATFORM_DETAILS.webrtcVersion,
      );
      assert.equal(report.request.unifiedSessionId, join.unifiedSessionId);
      assert.equal(report.request.sessionId, join.sessionId);
      assert.equal(
        report.request.deviceState.oneofKind,
        'apple',
        'the platform is iOS',
      );
      assert.ok(Array.isArray(traces(report)));
    },
  );

  scenario(
    'carries RTC traces: the joinRequest and the SFU calls, never SendStats itself',
    [
      `${SVJS} StreamSfuClient.ts:270-272, 698 (the SFU client traces joinRequest)`,
      `${SVJS} rpc/createClient.ts:106-143 (RPCs traced, SendStats excluded, SetPublisher's response too)`,
      `${SVJS} stats/SfuStatsReporter.ts:161-176 (all tracers drained into rtcStats)`,
      'plan D7: stats include RTC traces',
    ],
    async (world, t) => {
      const { fake, call } = world;
      const clock = useFakeClock(t);
      await call.join({ create: true });
      await fake.waitForRpc('SetPublisher');
      await advanceThroughReports(fake, clock, [1500, 4500]);
      const tags = fake
        .calls('SendStats')
        .flatMap((c) => traces(c).map((r) => r[0]));
      assert.ok(
        tags.includes('joinRequest'),
        `joinRequest traced (got ${[...new Set(tags)].join(', ')})`,
      );
      assert.ok(tags.includes('SetPublisher'));
      assert.ok(tags.includes('SetPublisherResponse'));
      assert.ok(!tags.includes('SendStats'));
    },
  );

  scenario(
    'sends no traces when enable_rtc_stats is off',
    [
      `${SVJS} Call.ts:1610, 2142 (tracing follows stats_options.enable_rtc_stats)`,
      `${SVJS} StreamSfuClient.ts:270-272 (no SFU tracer)`,
    ],
    async (world, t) => {
      const { fake, call } = world;
      const clock = useFakeClock(t);
      await call.join({ create: true });
      await advanceThroughReports(fake, clock, [1500, 4500]);
      const tags = fake
        .calls('SendStats')
        .flatMap((c) => traces(c).map((r) => r[0]));
      assert.ok(!tags.includes('joinRequest'));
      assert.ok(!tags.includes('SetPublisher'));
    },
    { fake: { enableRtcStats: false } },
  );

  scenario(
    'sends no stats when reporting_interval_ms is 0',
    [
      `${SVJS} Call.ts:2143 (a reporter only when reporting_interval_ms > 0)`,
      `${SVJS} stats/SfuStatsReporter.ts:245`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      await call.join({ create: true });
      await clock.advance(20_000);
      assert.equal(fake.calls('SendStats').length, 0);
    },
    { fake: { reportingIntervalMs: 0 } },
  );

  scenario(
    'flushes one last report on leave, carrying the leave reason',
    [
      `${SVJS} Call.ts:903-909 (trace call.leaveReason, then flush from the live peer connections)`,
      `${SVJS} stats/SfuStatsReporter.ts:264-275 (flush samples now and sends best-effort, unawaited)`,
      `${SVJS} stats/__tests__/SfuStatsReporter.test.ts:116 (flush resolves without awaiting the send)`,
    ],
    async (world) => {
      const { fake, call } = world;
      await joinAndPublish(world);
      await call.leave({ reason: 'done talking' });
      // a report from before the leave can still be on its way, so wait for the one that counts
      await fake.waitFor(
        () => leaveReasons(fake.calls('SendStats'))[0],
        'a report with the leave reason',
      );
      assert.deepEqual(leaveReasons(fake.calls('SendStats')), ['done talking']);
    },
  );
});
