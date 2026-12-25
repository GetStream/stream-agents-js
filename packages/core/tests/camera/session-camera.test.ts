import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import {
  ConfigurationError,
  NoFrames,
  Session,
  StreamAgents,
} from '../../src/index.js';
import { plugVoiceCalls } from '../../src/voice-call/calls.js';
import { type Connection, TestRouter } from '../router.js';
import { until } from '../stream-chat.js';
import { FakeCamera, fakePlatform } from '../voice-call/fake-call.js';

const asked = (atMs: number, limit: number) => ({
  type: 'tool_call',
  id: 'call_1',
  name: 'get_video_frames',
  arguments: JSON.stringify({ at_ms: atMs, limit }),
  request_id: 'task_1',
  turn_id: 'turn_1',
});

const pictures = (answer: Record<string, unknown>): string[] =>
  Array.isArray(answer['output'])
    ? (answer['output'] as { type: string; image_url?: { url: string } }[])
        .filter((part) => part.type === 'image_url')
        .map((part) =>
          part.image_url!.url.replace('data:image/jpeg;base64,', ''),
        )
    : [];

describe('session.camera', () => {
  let router: TestRouter;
  let api: StreamAgents;
  let log: string[];
  let camera: FakeCamera;
  let restore: () => void;

  beforeEach(async () => {
    router = await TestRouter.start();
    api = new StreamAgents({ url: router.url, customerId: 'local' });
    router.serve('POST', '/v1/agents/sessions', {
      status: 201,
      body: {
        id: 'sess_1',
        call_id: 'sess_1',
        call_type: 'agent',
        user_id: 'john',
        agent_id: 'john',
        state: 'live',
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    router.serve('POST', '/v1/agents/sessions/sess_1/stop', { status: 204 });
    log = [];
    camera = new FakeCamera(log);
    restore = plugVoiceCalls({ platform: fakePlatform(undefined, camera) });
  });

  afterEach(async () => {
    restore();
    await router.stop();
  });

  async function opened(): Promise<[Session, Connection]> {
    const opening = Session.open(api, {});
    const connection = await router.socket();
    return [await opening, connection];
  }

  const enabled = (session: Session) =>
    session.camera.state.getLatestValue().isCameraEnabled;

  it('is the same camera for the life of the session', async () => {
    const [session] = await opened();
    assert.equal(session.camera, session.camera);
    await session.close();
  });

  it('answers the agent in a text chat with what the camera showed, with no call', async () => {
    const [session, connection] = await opened();
    await session.camera.setCameraEnabled(true);
    const now = Date.now();
    camera.shows(7, 'AAAA', now - 300);
    camera.shows(8, 'BBBB', now - 50);

    connection.send(asked(now, 2));

    assert.deepEqual(pictures(await connection.next()), ['AAAA', 'BBBB']);
    assert.equal(enabled(session), true);
    await session.close();
  });

  it('forgets what it showed when turned off, and no longer answers', async () => {
    const [session, connection] = await opened();
    await session.camera.setCameraEnabled(true);
    camera.shows(1, 'AAAA');
    await session.camera.setCameraEnabled(false);

    assert.equal(enabled(session), false);
    assert.equal(camera.isOn, false);
    // Off, the session does not answer: a video worker may be the one asked.
    await session.camera.setCameraEnabled(true);
    connection.send(asked(Date.now(), 1));
    assert.equal((await connection.next())['output'], new NoFrames().message);
    await session.close();
  });

  it('says it is starting until it is on, is taken back or cannot be had', async () => {
    const [session] = await opened();
    const shown = () => {
      const { isCameraEnabled, isCameraStarting } =
        session.camera.state.getLatestValue();
      return { isCameraEnabled, isCameraStarting };
    };
    const off = { isCameraEnabled: false, isCameraStarting: false };
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });

    const takenBack = session.camera.setCameraEnabled(true);
    assert.deepEqual(shown(), { ...off, isCameraStarting: true });
    await session.camera.setCameraEnabled(false);
    assert.deepEqual(shown(), off);
    camera.held = undefined;
    open();
    await takenBack;
    assert.deepEqual(shown(), off);

    camera.refuse = new Error('the person refused the camera');
    await assert.rejects(session.camera.setCameraEnabled(true));
    assert.deepEqual(shown(), off);

    camera.refuse = undefined;
    await session.camera.setCameraEnabled(true);
    assert.deepEqual(shown(), { ...off, isCameraEnabled: true });
    await session.close();
    assert.deepEqual(shown(), off);
  });

  it("leaves another session's camera on when a start taken back lands late", async () => {
    const [first] = await opened();
    const [second] = await opened();
    let open = (): void => undefined;
    camera.held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const takenBack = first.camera.setCameraEnabled(true);
    await until(() => log.includes('camera.start'));
    await first.camera.setCameraEnabled(false);
    camera.held = undefined;
    await second.camera.setCameraEnabled(true);
    open();
    await takenBack;

    assert.equal(enabled(second), true);
    assert.equal(camera.isOn, true);
    await second.close();
    assert.equal(camera.isOn, false);
    await first.close();
  });

  it('goes off when the session closes', async () => {
    const [session] = await opened();
    await session.camera.setCameraEnabled(true);
    await session.close();

    assert.equal(camera.isOn, false);
    assert.equal(enabled(session), false);
  });

  it('turns no camera on for a session that has ended, and says why', async () => {
    const [session] = await opened();
    await session.close();

    await assert.rejects(
      session.camera.setCameraEnabled(true),
      ConfigurationError,
    );
    assert.equal(log.includes('camera.start'), false);
    assert.match(
      session.camera.state.getLatestValue().failure?.message ?? '',
      /ended/,
    );
  });

  it('keeps why a camera could not be had, until one that can be is turned on', async () => {
    const [session] = await opened();
    camera.refuse = new Error('the camera was not allowed');

    await assert.rejects(session.camera.setCameraEnabled(true), /not allowed/);
    assert.equal(enabled(session), false);
    assert.match(
      session.camera.state.getLatestValue().failure?.message ?? '',
      /not allowed/,
    );

    camera.refuse = undefined;
    await session.camera.setCameraEnabled(true);
    assert.equal(session.camera.state.getLatestValue().failure, undefined);
    await session.close();
  });

  it('goes off by itself when the camera fails, which is logged and no failure', async () => {
    const [session] = await opened();
    await session.camera.setCameraEnabled(true);
    camera.ends(new Error('another app took it'));

    assert.equal(enabled(session), false);
    assert.equal(session.camera.state.getLatestValue().failure, undefined);
    await session.close();
  });

  it('says how to opt in where the React Native platform has no camera', async () => {
    restore();
    restore = plugVoiceCalls({ platform: fakePlatform() });
    const [session] = await opened();

    await assert.rejects(
      session.camera.setCameraEnabled(true),
      /camera: true in its config plugin/,
    );
    await session.close();
  });

  it('says where the camera works where there is neither a platform nor a page', async () => {
    restore();
    restore = plugVoiceCalls({ platform: undefined });
    const [session] = await opened();

    await assert.rejects(
      session.camera.setCameraEnabled(true),
      // React Native's camera comes with its /voice entry: a text-chat-only app must import it.
      /works in a browser.*@stream-io\/stream-agents-react-native\/voice/s,
    );
    await session.close();
  });

  it("turns the page's camera on in a browser, where no platform offers one", async () => {
    restore();
    restore = plugVoiceCalls({ platform: undefined });
    const globals = globalThis as { document?: unknown; window?: unknown };
    globals.document = {};
    globals.window = {};
    try {
      const [session] = await opened();
      // Node has no media devices, as a page not on HTTPS has none.
      await assert.rejects(session.camera.setCameraEnabled(true), /HTTPS/);
      await session.close();
    } finally {
      delete globals.document;
      delete globals.window;
    }
  });
});
