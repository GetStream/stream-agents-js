import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { ConfigurationError, NoFrames, StreamAgents } from '../../src/index.js';
import { VoiceSession, VoiceState } from '../../src/voice.js';
import { TestRouter, type Connection } from '../router.js';
import { until } from '../stream-chat.js';
import {
  FakeCamera,
  type FakeVoiceCall,
  type Script,
  fakeCalls,
  fakePlatform,
} from './fake-call.js';

const AGENT = 'john';

/** The router asking for the newest `limit` frames the camera showed at `atMs`. */
const asked = (atMs: number, limit: number, id = 'call_1') => ({
  type: 'tool_call',
  id,
  name: 'get_video_frames',
  arguments: JSON.stringify({ at_ms: atMs, limit }),
  request_id: 'task_1',
  turn_id: 'turn_1',
});

/** The pictures in an answer to `get_video_frames`, as base64 JPEGs. */
const pictures = (answer: Record<string, unknown>): string[] =>
  Array.isArray(answer['output'])
    ? (answer['output'] as { type: string; image_url?: { url: string } }[])
        .filter((part) => part.type === 'image_url')
        .map((part) =>
          part.image_url!.url.replace('data:image/jpeg;base64,', ''),
        )
    : [];

describe('VoiceSession camera on the audio-only call', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let log: string[];
  let calls: FakeVoiceCall[];
  let camera: FakeCamera;
  let restore: () => void;
  let failJoin: unknown;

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
    camera = new FakeCamera(log);
    ({ calls, restore } = fakeCalls(log, {
      platform: fakePlatform(undefined, camera),
      script: (): Script => ({ join: failJoin }),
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

  const enabled = (voice: VoiceSession) =>
    voice.state.getLatestValue().isCameraEnabled;

  /** Joins with the camera, which comes on after the join, as on Android. */
  const joinLooking = async (voice: VoiceSession) => {
    await voice.join({ camera: true });
    await until(() => enabled(voice));
  };

  it('turns the camera on once the call is joined, when the join asks for it', async () => {
    const [voice] = await started();
    await joinLooking(voice);

    assert.deepEqual(log, [
      'join {"create":true,"muted":true}',
      'mic.on',
      'camera.start',
    ]);
    assert.equal(enabled(voice), true);
    await voice.end();
  });

  it('turns the camera on for a join that asks for it while another is under way', async () => {
    const [voice] = await started();
    await Promise.all([voice.join(), voice.join({ camera: true })]);
    await until(() => enabled(voice));

    assert.equal(log.filter((each) => each.startsWith('join')).length, 1);
    assert.equal(log.filter((each) => each === 'camera.start').length, 1);
    await voice.end();
  });

  it('stays joined when the camera a later join asks for cannot be had, and says why', async () => {
    const [voice] = await started();
    await voice.join();
    camera.refuse = new Error('the person refused the camera');
    await voice.join({ camera: true });
    await until(() => voice.state.getLatestValue().failure !== undefined);

    const { call, failure } = voice.state.getLatestValue();
    assert.equal(call, calls[0]);
    assert.equal(enabled(voice), false);
    assert.match(failure?.message ?? '', /refused the camera/);
    await voice.end();
  });

  it('leaves the camera off on a join that does not ask for it', async () => {
    const [voice] = await started();
    await voice.join();

    assert.equal(log.includes('camera.start'), false);
    assert.equal(enabled(voice), false);
    await voice.end();
  });

  it('turns no camera on before the call is joined', async () => {
    const [voice] = await started();
    await voice.setCameraEnabled(true);

    assert.equal(log.includes('camera.start'), false);
    assert.equal(enabled(voice), false);
    await voice.end();
  });

  it('opens no camera for a join that fails', async () => {
    failJoin = new Error('the SFU is down');
    const [voice] = await started();
    await assert.rejects(voice.join({ camera: true }));

    assert.equal(log.includes('camera.start'), false);
    assert.equal(enabled(voice), false);
    await voice.end();
  });

  it('answers the agent with the frames the camera kept, loaded as it asks', async () => {
    const [voice, connection] = await started();
    await voice.join();
    await voice.setCameraEnabled(true);
    const now = Date.now();
    camera.shows(41, 'AAAA', now - 600);
    camera.shows(42, 'BBBB', now - 100);

    connection.send(asked(now, 2));

    assert.deepEqual(pictures(await connection.next()), ['AAAA', 'BBBB']);
    await voice.end();
  });

  it('turns the camera off, forgetting what it showed, and on again with fresh frames', async () => {
    const [voice, connection] = await started();
    await voice.join();
    await voice.setCameraEnabled(true);
    camera.shows(1, 'AAAA');

    await voice.setCameraEnabled(false);
    assert.equal(enabled(voice), false);
    assert.equal(camera.isOn, false);
    assert.deepEqual(log.slice(-2), ['camera.start', 'camera.stop']);

    // Off, the session no longer answers: a video worker may be the one asked.
    await voice.setCameraEnabled(true);
    assert.equal(enabled(voice), true);
    connection.send(asked(Date.now(), 1));
    assert.equal((await connection.next())['output'], new NoFrames().message);
    await voice.end();
  });

  it('turns the camera on once however many times it is asked', async () => {
    const [voice] = await started();
    await voice.join();
    await Promise.all([
      voice.setCameraEnabled(true),
      voice.setCameraEnabled(true),
    ]);
    await voice.setCameraEnabled(true);

    assert.equal(log.filter((each) => each === 'camera.start').length, 1);
    await voice.end();
  });

  it('turns the camera off when this device leaves the call', async () => {
    const [voice] = await started();
    await joinLooking(voice);
    await voice.leave();

    assert.equal(camera.isOn, false);
    assert.equal(enabled(voice), false);
    assert.deepEqual(log.slice(-2), ['camera.stop', 'leave']);
  });

  it('leaves on, as it leaves the call, a camera the session had on before (D7)', async () => {
    const [owner] = await started();
    // Handed over, so leaving the call leaves the session, and the text chat, running.
    const voice = VoiceSession.of(owner.session);
    await voice.session.camera.setCameraEnabled(true);
    await voice.join({ camera: true });
    assert.equal(enabled(voice), true, 'shows the session camera that is on');
    await voice.leave();

    assert.equal(camera.isOn, true);
    assert.equal(
      voice.session.camera.state.getLatestValue().isCameraEnabled,
      true,
    );
    assert.equal(log.filter((each) => each === 'camera.start').length, 1);
    await owner.end();
    assert.equal(camera.isOn, false, 'off once the session ends');
  });

  it('leaves on, as it leaves the call, a camera the session was already turning on (D7)', async () => {
    const [owner] = await started();
    const voice = VoiceSession.of(owner.session);
    await voice.join();
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const chat = owner.session.camera.setCameraEnabled(true);
    const joined = voice.setCameraEnabled(true);
    open();
    await Promise.all([chat, joined]);
    assert.equal(enabled(voice), true);
    await voice.leave();

    assert.equal(camera.isOn, true);
    await owner.end();
  });

  it('turns off, as it leaves the call, a camera it turned on even once the session had it', async () => {
    const [owner] = await started();
    const voice = VoiceSession.of(owner.session);
    await joinLooking(voice);
    // The text chat asking for the camera that is on changes nothing about who turned it on.
    await voice.session.camera.setCameraEnabled(true);
    await voice.leave();

    assert.equal(camera.isOn, false);
    await owner.end();
  });

  it('stops following the session camera once it has left the call', async () => {
    const [owner] = await started();
    const store = owner.session.camera.state;
    const subscribe = store.subscribeWithSelector.bind(store);
    let live = 0;
    store.subscribeWithSelector = ((...args: Parameters<typeof subscribe>) => {
      live++;
      const unsubscribe = subscribe(...args);
      return () => {
        live--;
        unsubscribe();
      };
    }) as typeof store.subscribeWithSelector;
    try {
      // A chat's voice makes a voice session for each call, as VoiceState.forSession does.
      for (let call = 0; call < 3; call++) {
        const voice = VoiceSession.of(owner.session);
        await voice.join();
        await voice.leave();
      }
      assert.equal(live, 0, 'no voice session left behind is still following');
    } finally {
      store.subscribeWithSelector = subscribe;
    }
    await owner.end();
  });

  it('turns the camera off when the call ends by itself', async () => {
    const [voice] = await started();
    await joinLooking(voice);
    calls[0]!.going('left');

    await until(() => !camera.isOn, 'the camera stayed on');
    assert.equal(enabled(voice), false);
    await voice.end();
  });

  it('turns the camera off when it fails, forgets its frames, and keeps the call as it was', async () => {
    const [voice, connection] = await started();
    await joinLooking(voice);
    camera.shows(1, 'AAAA');
    camera.ends(new Error('another app took the camera'));

    assert.equal(enabled(voice), false);
    const { failure, call } = voice.state.getLatestValue();
    // As on Android: it only goes off, nothing asked for it to fail.
    assert.equal(failure, undefined);
    assert.ok(call, 'still on the call');
    // On again, what it showed before it failed is gone.
    await voice.setCameraEnabled(true);
    connection.send(asked(Date.now(), 1));
    assert.equal((await connection.next())['output'], new NoFrames().message);
    await voice.end();
  });

  it('turns the camera off when the app goes to the background, which is no failure', async () => {
    const [voice] = await started();
    await joinLooking(voice);
    camera.ends();

    assert.equal(enabled(voice), false);
    assert.equal(voice.state.getLatestValue().failure, undefined);
    await voice.end();
  });

  it('rejects a camera that cannot be had, keeping the call and why', async () => {
    const [voice] = await started();
    await voice.join();
    camera.refuse = new Error('the person refused the camera');

    await assert.rejects(voice.setCameraEnabled(true), /refused the camera/);
    assert.equal(enabled(voice), false);
    assert.match(
      voice.state.getLatestValue().failure?.message ?? '',
      /refused the camera/,
    );
    assert.ok(voice.state.getLatestValue().call);

    // Allowed now: turning it on works, and clears the failure.
    camera.refuse = undefined;
    await voice.setCameraEnabled(true);
    assert.equal(enabled(voice), true);
    assert.equal(voice.state.getLatestValue().failure, undefined);
    await voice.end();
  });

  it('joins when the camera the join asked for cannot be had, and says why', async () => {
    camera.refuse = new Error('the person refused the camera');
    const [voice] = await started();
    await voice.join({ camera: true });
    await until(() => voice.state.getLatestValue().failure !== undefined);

    assert.ok(voice.state.getLatestValue().call);
    assert.equal(enabled(voice), false);
    assert.match(
      voice.state.getLatestValue().failure?.message ?? '',
      /refused the camera/,
    );
    await voice.end();
  });

  it('stops a camera turned off while it was starting, and starts the next after it', async () => {
    const [voice] = await started();
    await voice.join();
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });

    const starting = voice.setCameraEnabled(true);
    await until(() => log.includes('camera.start'));
    await voice.setCameraEnabled(false);
    const again = voice.setCameraEnabled(true);
    camera.held = undefined;
    open();
    await starting;
    await again;

    assert.deepEqual(log.slice(-4), [
      'camera.start',
      'camera.stop',
      'camera.stop',
      'camera.start',
    ]);
    assert.equal(enabled(voice), true);
    assert.equal(camera.isOn, true);
    await voice.end();
  });

  it('says the camera is starting until it is on, was taken back or could not be had', async () => {
    const [voice] = await started();
    await voice.join();
    const shown = () => {
      const { isCameraEnabled, isCameraStarting } =
        voice.state.getLatestValue();
      return { isCameraEnabled, isCameraStarting };
    };
    const off = { isCameraEnabled: false, isCameraStarting: false };
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });

    const takenBack = voice.setCameraEnabled(true);
    assert.deepEqual(shown(), { ...off, isCameraStarting: true });
    await until(() => log.includes('camera.start'));
    await voice.setCameraEnabled(false);
    assert.deepEqual(shown(), off);
    camera.held = undefined;
    open();
    await takenBack;
    assert.deepEqual(shown(), off);
    assert.equal(camera.isOn, false);

    camera.refuse = new Error('the person refused the camera');
    await assert.rejects(voice.setCameraEnabled(true));
    assert.deepEqual(shown(), off);

    camera.refuse = undefined;
    await voice.setCameraEnabled(true);
    assert.deepEqual(shown(), { ...off, isCameraEnabled: true });
    await voice.leave();
    assert.deepEqual(shown(), off);
  });

  it('stops a camera whose start lands after the call was left', async () => {
    const [voice] = await started();
    await voice.join();
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });

    const starting = voice.setCameraEnabled(true);
    await until(() => log.includes('camera.start'));
    await voice.leave();
    open();
    await starting;

    assert.equal(log.at(-1), 'camera.stop');
    assert.equal(camera.isOn, false);
    assert.equal(enabled(voice), false);
  });

  it('says what to do when the platform offers no camera', async () => {
    restore();
    ({ calls, restore } = fakeCalls(log, { platform: fakePlatform() }));
    const [voice] = await started();
    await voice.join();

    await assert.rejects(voice.setCameraEnabled(true), ConfigurationError);
    assert.match(
      voice.state.getLatestValue().failure?.message ?? '',
      /camera: true/,
    );
    assert.ok(voice.state.getLatestValue().call);
    await voice.end();
  });

  it('shows the camera on a voice state, and turns it off with the call', async () => {
    const voice = VoiceState.create(() => VoiceSession.start(api.agent(AGENT)));
    voice.start();
    await router.socket();
    await until(() => voice.state.getLatestValue().isCallJoined);

    voice.setCameraEnabled(true);
    await until(() => voice.state.getLatestValue().isCameraEnabled);
    assert.equal(camera.isOn, true);

    voice.hangUp();
    assert.equal(voice.state.getLatestValue().isCameraEnabled, false);
    await voice.close();
    assert.equal(camera.isOn, false);
  });

  it('shows a camera that could not be turned on on a voice state as the call trouble', async () => {
    const voice = VoiceState.create(() => VoiceSession.start(api.agent(AGENT)));
    voice.start();
    await router.socket();
    await until(() => voice.state.getLatestValue().isCallJoined);
    camera.refuse = new Error('the camera broke');
    voice.setCameraEnabled(true);
    await until(() => voice.state.getLatestValue().error !== undefined);

    const { error, isCameraEnabled, isCallJoined } =
      voice.state.getLatestValue();
    assert.equal(isCameraEnabled, false);
    assert.equal(isCallJoined, true);
    assert.equal(error?.kind, 'call');
    assert.match(String(error?.failure.message), /the camera broke/);
    await voice.close();
  });

  it('turns a preview voice state camera on and off without a call', () => {
    const voice = VoiceState.preview();
    voice.setCameraEnabled(true);
    assert.equal(voice.state.getLatestValue().isCameraEnabled, true);
    voice.setCameraEnabled(false);
    assert.equal(voice.state.getLatestValue().isCameraEnabled, false);
  });
});
