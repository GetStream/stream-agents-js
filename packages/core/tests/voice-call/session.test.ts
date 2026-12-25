import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  CallFailedError,
  ConfigurationError,
  isLive,
  Session,
  StreamAgents,
  StreamAgentsError,
} from '../../src/index.js';
import { VoiceSession, type VoiceStatus } from '../../src/voice.js';
import {
  plugVoiceCalls,
  sessionCredentials,
} from '../../src/voice-call/calls.js';
import { inPage } from '../device.js';
import { type Connection, TestRouter } from '../router.js';
import { until } from '../stream-chat.js';
import { tokenFor } from '../tokens.js';
import {
  fakeCalls,
  fakePlatform,
  type FakeVoiceCall,
  participant,
  type Script,
} from './fake-call.js';
import { useFakeClock } from '../clock.js';

/** Calls `told` each time the voice session's state changes from now on. */
function changes(voice: VoiceSession, told: () => void): void {
  let first = true;
  voice.state.subscribe(() => {
    if (!first) {
      told();
    }
    first = false;
  });
}

/** A promise the test resolves, for a call or a leave that takes as long as the test says. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

const AGENT = 'john';

describe('VoiceSession on the audio-only call', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let log: string[];
  let calls: FakeVoiceCall[];
  let restore: () => void;
  let failJoin: unknown;
  let holdJoin: Promise<void> | undefined;
  let failMicrophone: unknown;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
    router.serve('POST', '/v1/agents/sessions', {
      status: 201,
      body: {
        id: 'sess_1',
        call_id: 'sess_1',
        call_type: 'agent',
        user_id: AGENT,
        agent_id: AGENT,
        state: 'live',
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    router.serve('POST', '/v1/agents/sessions/sess_1/stop', { status: 204 });
    log = [];
    failJoin = undefined;
    holdJoin = undefined;
    failMicrophone = undefined;
    ({ calls, restore } = fakeCalls(log, {
      script: (): Script => ({
        join: failJoin,
        held: holdJoin,
        microphone: failMicrophone,
      }),
    }));
  });

  afterEach(async () => {
    restore();
    await router.stop();
  });

  async function started(): Promise<[VoiceSession, Connection]> {
    const starting = VoiceSession.start(api.agent(AGENT));
    const connection = await router.socket();
    return [await starting, connection];
  }

  async function handed(): Promise<VoiceSession> {
    const opening = Session.open(api, { agent: AGENT, start_voice: true });
    await router.socket();
    return VoiceSession.of(await opening);
  }

  it('starts a session with voice on, for the agent named', async () => {
    const [voice] = await started();
    const created = router.received.find(
      (each) => each.path === '/v1/agents/sessions',
    );
    assert.deepEqual(created?.body, { agent: AGENT, start_voice: true });
    assert.equal(voice.state.getLatestValue().status, 'connecting');
    await voice.end();
  });

  it('starts a session from a device in its own zone', async () => {
    const [voice] = await inPage('Europe/Lisbon', started);
    const created = router.received.find(
      (each) => each.path === '/v1/agents/sessions',
    );
    assert.deepEqual(created?.body, {
      agent: AGENT,
      start_voice: true,
      timezone: 'Europe/Lisbon',
    });
    await voice.end();
  });

  it("joins the session's own call with the microphone on, creating it", async () => {
    const [voice] = await started();
    await voice.join();

    assert.deepEqual(
      log,
      ['join {"create":true,"muted":true}', 'mic.on'],
      'joined muted, then the microphone turned on once on the call',
    );
    const call = calls[0]!;
    assert.equal(voice.state.getLatestValue().call, call);
    assert.equal(call.cid, 'agent:sess_1');
    assert.equal(call.options.credentials.userId, 'john');
    assert.deepEqual(
      {
        muted: voice.state.getLatestValue().isMuted,
        status: voice.state.getLatestValue().status,
      },
      { muted: false, status: 'idle' },
    );
    await voice.end();
  });

  it('joins once however many times it is asked', async () => {
    const [voice] = await started();
    await Promise.all([voice.join(), voice.join()]);
    await voice.join();
    assert.equal(log.filter((each) => each.startsWith('join')).length, 1);
    await voice.end();
  });

  it('rejects a failed join, lets go of the microphone, and joins a fresh call when asked again', async () => {
    failJoin = new Error('Permission denied');
    const [voice] = await started();

    await assert.rejects(voice.join(), /Permission denied/);
    assert.equal(log.at(-1), 'leave', 'the call it never got on is let go of');
    assert.equal(voice.state.getLatestValue().status, 'idle');
    const failure = voice.state.getLatestValue().failure;
    assert.equal(
      failure?.message,
      'Permission denied',
      'kept for the app to show',
    );
    assert.ok(failure instanceof CallFailedError);
    assert.ok(failure instanceof StreamAgentsError);
    assert.equal(failure.cause, failJoin);

    failJoin = undefined;
    calls.splice(0);
    await voice.join();
    assert.equal(calls.length, 1, 'the failed call is never reused');
    assert.equal(voice.state.getLatestValue().call, calls[0]);
    assert.equal(
      voice.state.getLatestValue().failure,
      undefined,
      'a join that works clears it',
    );
    await voice.end();
  });

  it('keeps the message of a failure that is not an Error', async () => {
    failJoin = { name: 'NotAllowedError', message: 'Permission denied' };
    const [voice] = await started();

    await assert.rejects(voice.join());
    const failure = voice.state.getLatestValue().failure;
    assert.ok(failure instanceof CallFailedError);
    assert.equal(failure.message, 'Permission denied');
    assert.equal(failure.cause, failJoin);
    await voice.end();
  });

  it('connects again when a failed join is tried again, rather than staying idle', async () => {
    failJoin = new Error('Permission denied');
    const [voice] = await started();
    await assert.rejects(voice.join(), /Permission denied/);

    failJoin = undefined;
    const seen: VoiceStatus[] = [];
    voice.state.subscribeWithSelector(
      ({ status }) => ({ status }),
      ({ status }, before) => before && seen.push(status),
    );
    await voice.join();
    assert.deepEqual(seen, ['connecting', 'idle']);
    await voice.end();
  });

  it('fails the join, saying why, when there is no call client or platform to call on', async () => {
    const unplugged = plugVoiceCalls({ factory: undefined });
    try {
      const [voice] = await started();
      await assert.rejects(voice.join(), ConfigurationError);
      assert.match(
        voice.state.getLatestValue().failure?.message ?? '',
        /call client/,
      );
      await voice.end();
    } finally {
      unplugged();
    }
    const noPlatform = plugVoiceCalls({ platform: undefined });
    try {
      const [voice] = await started();
      await assert.rejects(voice.join(), /run in a browser with WebRTC/);
      await voice.end();
    } finally {
      noPlatform();
    }
  });

  it('fails the join when there is no Stream key or user to join as', async () => {
    // The credentials a session's own client has: none, on a local router without a key.
    restore();
    ({ calls, restore } = fakeCalls(log, { platform: fakePlatform() }));
    const real = plugVoiceCalls({ credentials: sessionCredentials });
    try {
      const [voice] = await started();
      await assert.rejects(voice.join(), /Stream key and a user/);
      assert.equal(calls.length, 0);
      await voice.end();
    } finally {
      real();
    }
  });

  it('refuses to join as somebody other than who the session was opened as', async () => {
    await api.setUser({ id: 'john', name: 'John' }, tokenFor('john'));
    restore();
    ({ calls, restore } = fakeCalls(log, {
      credentials: async () => ({
        apiKey: 'key',
        userId: 'jane',
        token: async () => 'token',
      }),
    }));
    const [voice] = await started();
    await assert.rejects(voice.join(), /opened as john/);
    assert.equal(calls.length, 0, 'nothing is dialled as jane');
    await voice.end();
  });

  it('mutes and unmutes the microphone', async () => {
    const [voice] = await started();
    await voice.setMuted(true);
    assert.equal(
      voice.state.getLatestValue().isMuted,
      true,
      'kept for when it joins',
    );
    await voice.setMuted(false);
    assert.equal(voice.state.getLatestValue().isMuted, false);

    await voice.join();
    await voice.setMuted(true);
    assert.equal(voice.state.getLatestValue().isMuted, true);
    await voice.setMuted(false);
    assert.equal(voice.state.getLatestValue().isMuted, false);
    assert.deepEqual(log.slice(-2), ['mic.off', 'mic.on']);
    await voice.end();
  });

  it('says the microphone is as the call has it, whoever turned it on or off', async () => {
    const [voice] = await started();
    await voice.join();
    const call = calls[0]!;

    call.state.partialNext({ isMuted: true });
    assert.equal(voice.state.getLatestValue().isMuted, true);
    call.state.partialNext({ isMuted: false });
    assert.equal(voice.state.getLatestValue().isMuted, false);
    await voice.end();
  });

  it('stays on the call when the microphone fails, and shows why', async () => {
    failMicrophone = new Error('microphone permission denied');
    const [voice] = await started();
    await voice.join();

    assert.deepEqual(log, ['join {"create":true,"muted":true}', 'mic.failed']);
    const { call, isMuted, failure } = voice.state.getLatestValue();
    assert.equal(call, calls[0], 'still on the call, hearing the agent');
    assert.equal(isMuted, true);
    assert.match(String(failure?.cause), /permission denied/);
    await voice.end();
  });

  it('lets go of a call that left by itself, and dials a fresh one on the next join', async () => {
    const [voice] = await started();
    await voice.join();
    calls[0]!.going('left');
    await until(
      () => voice.state.getLatestValue().call === undefined,
      'the left call was kept',
    );
    const { status, failure } = voice.state.getLatestValue();
    assert.equal(status, 'idle');
    assert.ok(failure, 'why is shown');
    assert.equal(log.includes('leave'), false, 'a left call is not left again');

    await voice.join();
    assert.equal(voice.state.getLatestValue().call, calls[1]);
    await voice.leave();
  });

  it('leaves a call that could not reconnect, shows why, and dials a fresh one on the next join', async () => {
    const [voice] = await started();
    await voice.join();
    calls[0]!.going('reconnecting-failed');
    await until(() => voice.state.getLatestValue().call === undefined);
    assert.equal(log.at(-1), 'leave', 'the microphone and audio are let go');
    assert.match(
      String(voice.state.getLatestValue().failure?.cause),
      /could not reconnect/,
    );
    await voice.join();
    assert.equal(voice.state.getLatestValue().call, calls[1]);
    await voice.leave();
  });

  it('joins muted when muted before joining, so the microphone is never published', async () => {
    const [voice] = await started();
    await voice.setMuted(true);
    await voice.join();

    assert.deepEqual(log, ['join {"create":true,"muted":true}']);
    assert.equal(voice.state.getLatestValue().isMuted, true);
    await voice.setMuted(false);
    assert.equal(log.at(-1), 'mic.on');
    assert.equal(voice.state.getLatestValue().isMuted, false);
    await voice.end();
  });

  it('mutes once joined when muted while the call was dialling', async () => {
    const joined = gate();
    holdJoin = joined.wait;
    const [voice] = await started();
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));

    await voice.setMuted(true);
    joined.open();
    await joining;
    assert.equal(
      log.includes('mic.on'),
      false,
      'the microphone is never turned on',
    );
    assert.equal(voice.state.getLatestValue().isMuted, true);
    await voice.end();
  });

  it('keeps why muting failed until it next works, so an app shows no stale error', async () => {
    const [voice] = await started();
    await voice.join();
    const call = calls[0]!;
    const setMuted = call.setMuted;
    call.setMuted = async () => {
      throw new Error('Permission denied');
    };

    await assert.rejects(voice.setMuted(false), /Permission denied/);
    assert.equal(
      voice.state.getLatestValue().failure?.message,
      'Permission denied',
    );

    call.setMuted = setMuted;
    await voice.setMuted(true);
    assert.equal(voice.state.getLatestValue().failure, undefined);
    await voice.end();
  });

  it('does not show a call it left as muted when the mute lands after', async () => {
    const [voice] = await started();
    await voice.join();
    const muted = gate();
    calls[0]!.setMuted = async () => {
      log.push('mic.off');
      await muted.wait;
    };

    const muting = voice.setMuted(true);
    await until(() => log.includes('mic.off'));
    await voice.leave();
    muted.open();
    await muting;

    assert.equal(voice.state.getLatestValue().isMuted, false);
  });

  it('turns off a microphone that came on as the call was left', async () => {
    const [voice] = await started();
    await voice.join();
    await voice.setMuted(true);
    const unmuted = gate();
    const call = calls[0]!;
    const setMuted = call.setMuted.bind(call);
    call.setMuted = async (muted) => {
      if (!muted) {
        log.push('mic.on');
        await unmuted.wait;
        return;
      }
      await setMuted(muted);
    };

    const unmuting = voice.setMuted(false);
    await until(() => log.at(-1) === 'mic.on');
    await voice.leave();
    unmuted.open();
    await unmuting;

    assert.equal(log.at(-1), 'mic.off', 'the call left is not left listening');
  });

  it('closes the session it started when it leaves', async () => {
    const [voice] = await started();
    await voice.join();
    await voice.leave();

    assert.equal(log.at(-1), 'leave');
    assert.equal(isLive(voice.session.state.getLatestValue()), false);
    assert.equal(voice.state.getLatestValue().call, undefined);
    assert.equal(
      voice.state.getLatestValue().status,
      'idle',
      'a call that is over is not still connecting',
    );
  });

  it('refuses to rejoin an owned session after leaving stopped its agent', async () => {
    const [voice] = await started();
    await voice.leave();
    await assert.rejects(() => voice.join(), ConfigurationError);
    assert.equal(voice.state.getLatestValue().call, undefined);
    assert.equal(voice.state.getLatestValue().status, 'idle');
  });

  it('shows a session that ended before it was joined as idle, rather than connecting', async () => {
    const [voice] = await started();
    await voice.session.close();

    await assert.rejects(() => voice.join(), ConfigurationError);
    assert.equal(voice.state.getLatestValue().status, 'idle');
    assert.match(voice.state.getLatestValue().failure?.message ?? '', /ended/);
  });

  it('leaves the call when its person signs out, saying so rather than that the session ended', async () => {
    await api.setUser({ id: 'john', name: 'John' }, tokenFor('john'));
    const [voice] = await started();
    await voice.join();

    api.clearUser();
    await until(
      () => voice.state.getLatestValue().failure !== undefined,
      'the app was never told why the call went',
    );

    const { call, failure } = voice.state.getLatestValue();
    assert.equal(log.at(-1), 'leave');
    assert.equal(call, undefined);
    assert.match(failure?.message ?? '', /signed out/);
    assert.match(failure?.message ?? '', /sessions\.attach/);
    assert.equal(
      router.requestsTo('POST', '/v1/agents/sessions/sess_1/stop').length,
      0,
    );
    await assert.rejects(() => voice.join(), /signed out/);
  });

  it('refuses to join again once the session has ended under the call', async () => {
    const [voice] = await started();
    await voice.join();
    await voice.session.close();

    await assert.rejects(() => voice.join(), ConfigurationError);
    await voice.end();
  });

  it('refuses to rejoin an attached session after leaving closed its watcher', async () => {
    router.serve('GET', '/v1/agents/sessions/sess_1', {
      body: {
        id: 'sess_1',
        call_id: 'sess_1',
        call_type: 'agent',
        user_id: AGENT,
        agent_id: AGENT,
        state: 'live',
        modality: 'voice',
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    const voice = await VoiceSession.attach(api, 'sess_1');
    await router.socket();
    await voice.leave();
    await assert.rejects(() => voice.join(), ConfigurationError);
    assert.equal(voice.state.getLatestValue().call, undefined);
    assert.equal(voice.state.getLatestValue().status, 'idle');
  });

  it('connects again when it joins after leaving', async () => {
    const voice = await handed();
    await voice.join();
    await voice.leave();

    const seen: VoiceStatus[] = [];
    voice.state.subscribeWithSelector(
      ({ status }) => ({ status }),
      ({ status }, before) => before && seen.push(status),
    );
    await voice.join();
    assert.deepEqual(seen, ['connecting', 'idle']);
    assert.equal(calls.length, 2, 'a fresh call for each join');
    await voice.end();
  });

  it('refuses a join asked for while leaving closes its session, rather than dialling under it', async () => {
    const [voice, connection] = await started();
    await voice.join();
    const left = gate();
    calls[0]!.leave = async () => {
      log.push('leave');
      await left.wait;
    };

    const leaving = voice.leave();
    await until(() => log.includes('leave'));
    const refused = assert.rejects(voice.join(), ConfigurationError);
    left.open();
    await leaving;

    await refused;
    assert.equal(calls.length, 1, 'no second call was dialled');
    assert.equal(voice.state.getLatestValue().call, undefined);
    assert.equal(voice.state.getLatestValue().status, 'idle');
    assert.match(voice.state.getLatestValue().failure?.message ?? '', /ended/);
    assert.deepEqual(await connection.next(), { type: 'close' });
  });

  it('dials nothing for a join a later leave overtook before it dialled', async () => {
    const voice = await handed();
    await voice.join();
    const left = gate();
    calls[0]!.leave = async () => {
      log.push('leave');
      await left.wait;
    };

    const leaving = voice.leave();
    await until(() => log.includes('leave'));
    const joining = voice.join();
    const ending = voice.end();
    left.open();
    await Promise.all([leaving, joining, ending]);

    assert.equal(calls.length, 1, 'no call was dialled only to be hung up');
    assert.equal(voice.state.getLatestValue().call, undefined);
    assert.equal(voice.state.getLatestValue().status, 'idle');
    assert.equal(voice.state.getLatestValue().failure, undefined);
    assert.equal(isLive(voice.session.state.getLatestValue()), false);
  });

  it('joins a fresh call once the one it is leaving has gone, when leaving keeps the session', async () => {
    const voice = await handed();
    await voice.join();
    const left = gate();
    calls[0]!.leave = async () => {
      log.push('leave');
      await left.wait;
      log.push('left');
    };

    const leaving = voice.leave();
    await until(() => log.includes('leave'));
    const joining = voice.join();
    left.open();
    await Promise.all([leaving, joining]);

    assert.deepEqual(
      log.slice(log.indexOf('leave')),
      ['leave', 'left', 'join {"create":true,"muted":true}', 'mic.on'],
      'the call is left before the next is dialled',
    );
    assert.equal(voice.state.getLatestValue().call, calls[1]);
    assert.equal(isLive(voice.session.state.getLatestValue()), true);
    await voice.end();
  });

  it('joins again after a leave asked for while joining, though that join landed after the leave', async () => {
    const voice = await handed();
    const joined = gate();
    holdJoin = joined.wait;
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));
    holdJoin = undefined;
    const left = gate();
    calls[0]!.leave = async () => {
      log.push('leave');
      await left.wait;
    };

    const leaving = voice.leave();
    joined.open();
    await until(() => log.includes('leave'));
    const rejoining = voice.join();
    left.open();
    await Promise.all([leaving, joining, rejoining]);

    assert.equal(calls.length, 2);
    assert.equal(voice.state.getLatestValue().call, calls[1]);
    await voice.end();
  });

  it('dials a join asked for after a leave only once the join left while dialling has hung up', async () => {
    const voice = await handed();
    const joined = gate();
    holdJoin = joined.wait;
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));
    holdJoin = undefined;

    await voice.leave();
    const rejoining = voice.join();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls.length, 1, 'no second call while the first may land');
    joined.open();
    await Promise.all([joining, rejoining]);

    assert.equal(calls.length, 2);
    assert.ok(
      log.indexOf('leave') <
        log.lastIndexOf(log.filter((each) => each.startsWith('join')).at(-1)!),
      'the stale call left before the next was dialled',
    );
    assert.equal(voice.state.getLatestValue().call, calls[1]);
    await voice.end();
  });

  it('ends the session without waiting on a stalled dial, when leaving a second time after a rejoin', async () => {
    const opening = Session.open(api, { agent: AGENT, start_voice: true });
    const connection = await router.socket();
    const voice = VoiceSession.of(await opening);
    const stalled = gate();
    holdJoin = stalled.wait;
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));
    holdJoin = undefined;

    await voice.leave();
    const rejoining = voice.join();
    const ending = voice.end();
    await until(() => !isLive(voice.session.state.getLatestValue()));
    await ending;
    assert.deepEqual(await connection.next(), { type: 'close' });
    assert.equal(calls.length, 1, 'the rejoin was never dialled');

    stalled.open();
    await Promise.all([joining, rejoining]);
    assert.equal(voice.state.getLatestValue().call, undefined);
  });

  it('ends the session without waiting for a join that is still dialling', async () => {
    const [voice, connection] = await started();
    const joined = gate();
    holdJoin = joined.wait;
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));

    const ending = voice.end();
    await until(() => !isLive(voice.session.state.getLatestValue()));
    await ending;
    assert.deepEqual(await connection.next(), { type: 'close' });
    assert.equal(voice.state.getLatestValue().status, 'idle');

    joined.open();
    await joining;
    assert.equal(voice.state.getLatestValue().call, undefined);
  });

  it('hangs up a call whose join lands after a leave, rather than publishing it', async () => {
    const voice = await handed();
    const joined = gate();
    holdJoin = joined.wait;
    const joining = voice.join();
    await until(() => log.some((each) => each.startsWith('join')));

    const leaving = voice.leave();
    const shown: boolean[] = [];
    changes(voice, () =>
      shown.push(voice.state.getLatestValue().call !== undefined),
    );
    joined.open();
    await Promise.all([leaving, joining]);

    assert.deepEqual(shown.filter(Boolean), []);
    assert.deepEqual(
      log.slice(log.findIndex((each) => each.startsWith('join')) + 1),
      ['leave'],
      'the call it landed on is left',
    );
    assert.deepEqual(
      {
        call: voice.state.getLatestValue().call,
        muted: voice.state.getLatestValue().isMuted,
        status: voice.state.getLatestValue().status,
        failure: voice.state.getLatestValue().failure,
      },
      { call: undefined, muted: false, status: 'idle', failure: undefined },
    );
    await voice.end();
  });

  it('leaves the call and says why when the session ends under it', async () => {
    const [voice, connection] = await started();
    await voice.join();

    connection.socket.close(1000);
    await until(() => voice.state.getLatestValue().call === undefined);

    assert.equal(log.at(-1), 'leave');
    assert.equal(voice.state.getLatestValue().status, 'idle');
    assert.match(voice.state.getLatestValue().failure?.message ?? '', /ended/);
    await voice.end();
  });

  it('leaves the call when its socket dropped and the router says the session has ended', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    router.serve('GET', '/v1/agents/sessions/sess_1', {
      body: { id: 'sess_1', call_id: 'sess_1', state: 'ended' },
    });
    const [voice, connection] = await started();
    await voice.join();

    connection.socket.terminate();
    await until(() => voice.state.getLatestValue().call === undefined);

    assert.equal(log.at(-1), 'leave');
    assert.match(voice.state.getLatestValue().failure?.message ?? '', /ended/);
    await voice.end();
  });

  it('stays on the call when the app lets go of the session, which goes on with voice on', async () => {
    const [voice] = await started();
    await voice.join();
    const call = voice.state.getLatestValue().call;

    await voice.session.detach();

    assert.equal(voice.state.getLatestValue().call, call, 'still on the call');
    assert.notEqual(log.at(-1), 'leave');
    assert.equal(voice.state.getLatestValue().failure, undefined);
    await voice.leave();
  });

  it("stays on the call when the session's socket drops, but says so", async (t) => {
    useFakeClock(t, { autoAdvance: true });
    router.serve('GET', '/v1/agents/sessions/sess_1', {
      status: 403,
      body: { error: { message: 'no' } },
    });
    const [voice, connection] = await started();
    await voice.join();

    connection.socket.terminate();
    await until(() => voice.state.getLatestValue().failure !== undefined);

    const { connection: dropped } = voice.session.state.getLatestValue();
    assert.equal(
      voice.state.getLatestValue().failure,
      dropped.kind === 'closed' ? dropped.cause : undefined,
    );
    assert.equal(voice.state.getLatestValue().call, calls[0]);
    assert.ok(!log.includes('leave'));
    await voice.end();
  });

  it('stays on the call of a session nothing watches, which goes on until it is closed', async () => {
    const session = await Session.open(
      api,
      { agent: AGENT, start_voice: true },
      { watch: false },
    );
    const voice = VoiceSession.of(session);

    await voice.join();

    assert.ok(voice.state.getLatestValue().call);
    assert.ok(!log.includes('leave'), 'never hung up');
    await voice.leave();
  });

  it('leaves a session it was handed running, unless it ends it', async () => {
    const opening = Session.open(api, { agent: AGENT, start_voice: true });
    await router.socket();
    const session = await opening;

    const visitor = VoiceSession.of(session);
    await visitor.join();
    await visitor.leave();
    assert.equal(isLive(session.state.getLatestValue()), true);

    const host = VoiceSession.of(session);
    await host.join();
    await host.end();
    assert.equal(isLive(session.state.getLatestValue()), false);
  });

  it("attaches to a call by the session's id alone, and leaving keeps the session going", async () => {
    router.serve('GET', '/v1/agents/sessions/sess_1', {
      body: {
        id: 'sess_1',
        call_id: 'sess_1',
        call_type: 'agent',
        user_id: AGENT,
        agent_id: AGENT,
        state: 'live',
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    const attaching = VoiceSession.resume(api, 'sess_1');
    const connection = await router.socket();
    const voice = await attaching;
    await voice.join();

    assert.equal(connection.path, '/v1/agents/sessions/sess_1/events');
    assert.equal(calls[0]?.cid, 'agent:sess_1');
    const sent: string[] = [];
    connection.socket.on('message', (data) => sent.push(String(data)));
    await voice.leave();
    assert.equal(isLive(voice.session.state.getLatestValue()), false);
    assert.equal(
      router.requestsTo('POST', '/v1/agents/sessions/sess_1/stop').length,
      0,
    );
    assert.deepEqual(
      sent.filter((frame) => frame.includes('"close"')),
      [],
      'the conversation goes on',
    );
  });

  it('refuses a session held in writing', async () => {
    router.serve('POST', '/v1/agents/sessions', {
      status: 201,
      body: {
        id: 'sess_2',
        user_id: AGENT,
        agent_id: AGENT,
        state: 'live',
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    const opening = Session.open(api, { agent: AGENT });
    await router.socket();
    const session = await opening;

    assert.throws(() => VoiceSession.of(session), ConfigurationError);
    await session.close();
  });

  it('shows what the agent is doing, with speaking taken from the call', async () => {
    const [voice, connection] = await started();
    const seen: VoiceStatus[] = [];
    voice.state.subscribeWithSelector(
      ({ status }) => ({ status }),
      ({ status }, before) => before && seen.push(status),
    );
    await voice.join();
    const call = calls[0]!;

    async function after(frame: Record<string, unknown>): Promise<void> {
      connection.send(frame);
      for await (const event of voice.session.events()) {
        if (event.kind === frame['type']) {
          return;
        }
      }
    }

    call.speaking(true);
    await after({ type: 'hearing' });
    call.speaking(false);
    await after({ type: 'heard' });
    await after({ type: 'responding' });
    await after({ type: 'delegated', skill: 'search' });
    await after({ type: 'task_settled', skill: 'search' });
    call.others(participant({ userId: AGENT, isSpeaking: true }));
    await after({ type: 'responded' });
    call.others(participant({ userId: AGENT, isSpeaking: false }));

    assert.deepEqual(seen, [
      'idle',
      'listening',
      'idle',
      'thinking',
      'speaking',
      'idle',
    ]);
    await voice.end();
  });

  describe('a reply written before it is spoken', () => {
    const reply = 'Octopuses have three hearts.';

    async function fed(
      voice: VoiceSession,
      connection: Connection,
      frame: Record<string, unknown>,
    ) {
      connection.send(frame);
      for await (const event of voice.session.events()) {
        if (event.kind === frame['type']) {
          return;
        }
      }
    }

    async function written(
      voice: VoiceSession,
      connection: Connection,
    ): Promise<void> {
      await fed(voice, connection, { type: 'responding', turn_id: 't1' });
      await fed(voice, connection, {
        type: 'response_delta',
        turn_id: 't1',
        text: reply,
      });
      await fed(voice, connection, {
        type: 'responded',
        turn_id: 't1',
        text: reply,
      });
      assert.equal(voice.state.getLatestValue().status, 'thinking');
      await fed(voice, connection, {
        type: 'speaking',
        turn_id: 't1',
        synthesis_id: 't1',
        text: reply,
        at: '2026-10-27T12:00:00Z',
      });
    }

    it('thinks until the call hears it, then speaks', async () => {
      const [voice, connection] = await started();
      await voice.join();
      const call = calls[0]!;
      const seen: VoiceStatus[] = [];
      changes(voice, () => {
        if (seen.at(-1) !== voice.state.getLatestValue().status) {
          seen.push(voice.state.getLatestValue().status);
        }
      });

      await written(voice, connection);
      assert.equal(voice.state.getLatestValue().status, 'thinking');
      call.others(participant({ userId: AGENT, isSpeaking: true }));
      call.others(participant({ userId: AGENT, isSpeaking: false }));

      assert.deepEqual(seen, ['thinking', 'speaking', 'idle']);
      await voice.end();
    });

    it('stops thinking when the call never hears it', async (t) => {
      useFakeClock(t, { autoAdvance: true });
      const [voice, connection] = await started();
      await voice.join();

      await written(voice, connection);
      assert.equal(voice.state.getLatestValue().status, 'thinking');
      await new Promise((resolve) => setTimeout(resolve, 1_600));

      assert.equal(voice.state.getLatestValue().status, 'idle');
      await voice.end();
    });
  });

  it('reads the microphone level from the platform the call runs on, while on it', async () => {
    restore();
    ({ calls, restore } = fakeCalls(log, {
      platform: fakePlatform(() => 0.25),
    }));
    const [voice] = await started();
    assert.equal(voice.microphoneLevel(), null, 'off the call');
    await voice.join();
    assert.equal(voice.microphoneLevel(), 0.25);
    await voice.end();
    assert.equal(voice.microphoneLevel(), null);
  });

  it('stops following the call once it has left', async () => {
    const [voice] = await started();
    await voice.join();
    const call = calls[0]!;
    await voice.end();

    assert.equal(call.state.observed, 0);
    let told = 0;
    changes(voice, () => told++);
    call.others(participant({ userId: AGENT, isSpeaking: true }));
    assert.equal(told, 0);
  });
});
