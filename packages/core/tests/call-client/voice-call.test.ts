import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import type { AudioPlaybackContext } from '../../src/call/media-platform.js';
import { VoiceCallClient } from '../../src/call/voice-call.js';
import type { SfuRequest } from '../../src/generated/sfu/video/sfu/event/events.js';
import {
  ErrorCode,
  Participant,
  PublishOption,
  SdkType,
  CallState as SfuCallState,
  TrackType,
  WebsocketReconnectStrategy,
} from '../../src/generated/sfu/video/sfu/models/models.js';
import {
  AUDIO_OFFER_SDP,
  fakeAudioPlayback,
  FakePeerConnection,
  fakePlatform,
  FakeStream,
  FakeTrack,
  FakeWebSocket,
  type FetchCall,
  installFakeFetch,
  installFakeWebSocket,
  waitFor,
} from './fakes.js';
import { useFakeClock } from '../clock.js';

const SFU_URL = 'https://sfu.test/twirp';
const COORDINATOR_URL = 'https://coordinator.test';
const HINT_URL = 'https://hint.test/';

type JoinRequestPayload = Extract<
  SfuRequest['requestPayload'],
  { oneofKind: 'joinRequest' }
>;

/**
 * A fake coordinator and SFU behind `fetch` and `WebSocket`: answers the join, the location hint
 * and the Twirp calls, and joins every socket that sends a `joinRequest`.
 */
class FakeBackend {
  readonly coordinatorJoins: FetchCall[] = [];
  readonly twirp: { method: string; body: unknown }[] = [];
  readonly joinRequests: JoinRequestPayload['joinRequest'][] = [];
  capabilities = ['send-audio', 'join-call'];
  edge = 'sfu-1';
  /** Withhold the join response, e.g. to leave while joining. */
  holdJoinResponse = false;
  /** What the coordinator answers a join with instead of the call, such as a refusal. */
  coordinatorFailure: { status: number; body: unknown } | undefined;
  /** Whether the SFU refuses what the publisher offers. */
  refusePublisher = false;
  /** The call settings' `extra_opts`, as Stream manages them per call type. */
  extraOpts: unknown;
  restore: () => void;

  constructor() {
    const restoreWs = installFakeWebSocket();
    const fetchMock = installFakeFetch((call) => this.handle(call));
    FakeWebSocket.onCreate = (ws) => this.accept(ws);
    this.restore = () => {
      restoreWs();
      fetchMock.restore();
    };
  }

  get sockets() {
    return FakeWebSocket.sockets;
  }

  get socket() {
    return FakeWebSocket.sockets.at(-1)!;
  }

  private handle(call: FetchCall) {
    const { url } = call;
    if (url.href === HINT_URL)
      return { body: {}, headers: { 'x-amz-cf-pop': 'FRA56-P1' } };
    if (url.origin === COORDINATOR_URL) {
      this.coordinatorJoins.push(call);
      if (this.coordinatorFailure) return this.coordinatorFailure;
      return {
        body: {
          credentials: {
            token: 'sfu-token',
            ice_servers: [
              { urls: ['stun:stun.test'], username: 'u', password: 'p' },
            ],
            server: {
              edge_name: this.edge,
              url: SFU_URL,
              ws_endpoint: `wss://${this.edge}.test/ws`,
            },
          },
          stats_options: { reporting_interval_ms: 0, enable_rtc_stats: false },
          own_capabilities: this.capabilities,
          call: {
            settings: {
              audio: {
                opus_dtx_enabled: true,
                redundant_coding_enabled: true,
                hifi_audio_enabled: false,
              },
              ...(this.extraOpts !== undefined && {
                extra_opts: this.extraOpts,
              }),
            },
          },
        },
      };
    }
    const method = url.pathname.split('/').at(-1) ?? '';
    this.twirp.push({ method, body: call.body });
    if (method === 'SetPublisher') {
      if (this.refusePublisher) {
        return {
          body: {
            sdp: '',
            sessionId: 's',
            error: { code: 'ERROR_CODE_REQUEST_VALIDATION_FAILED' },
          },
        };
      }
      return {
        body: {
          sdp: AUDIO_OFFER_SDP.replace('a=sendonly', 'a=recvonly'),
          sessionId: 's',
        },
      };
    }
    return { body: {} };
  }

  private accept(ws: FakeWebSocket) {
    setTimeout(() => ws.open(), 0);
    ws.onRequest = (request) => {
      const payload = request.requestPayload;
      if (payload.oneofKind !== 'joinRequest') return;
      this.joinRequests.push(payload.joinRequest);
      if (this.holdJoinResponse) return;
      const { sessionId } = payload.joinRequest;
      setTimeout(() => {
        ws.emit({
          oneofKind: 'joinResponse',
          joinResponse: {
            reconnected: false,
            fastReconnectDeadlineSeconds: 0,
            publishOptions: [
              PublishOption.create({
                trackType: TrackType.AUDIO,
                id: 1,
                codec: {
                  name: 'opus',
                  clockRate: 48000,
                  payloadType: 111,
                  fmtp: '',
                  encodingParameters: '2',
                },
              }),
            ],
            callState: SfuCallState.create({
              participants: [
                Participant.create({
                  userId: 'me',
                  sessionId,
                  trackLookupPrefix: 'me',
                  name: 'Me',
                }),
              ],
            }),
          },
        });
      }, 0);
    };
  }

  twirpCalls(method: string) {
    return this.twirp.filter((c) => c.method === method);
  }
}

const audioSession = () => {
  const calls: string[] = [];
  return {
    calls,
    session: {
      start: async () => {
        calls.push('start');
      },
      stop: async () => {
        calls.push('stop');
      },
    },
  };
};

/** Runs `body` with `navigator` as given, then puts the real one back. */
const withNavigator = async (
  navigator: { product?: string; userAgent?: string },
  body: () => Promise<void>,
) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: navigator,
  });
  try {
    await body();
  } finally {
    Object.defineProperty(globalThis, 'navigator', original);
  }
};

describe('call client: VoiceCallClient', () => {
  let backend: FakeBackend;
  beforeEach(() => {
    backend = new FakeBackend();
    FakePeerConnection.created = [];
  });
  afterEach(() => backend.restore());

  const makeCall = (platform = fakePlatform()) =>
    new VoiceCallClient(
      {
        type: 'agent',
        id: 'call-1',
        credentials: {
          apiKey: 'key',
          userId: 'me',
          token: async () => 'jwt',
          baseUrl: COORDINATOR_URL,
        },
        platform,
      },
      {
        locationHintUrl: HINT_URL,
        joinResponseTimeout: 500,
        rpcRequestTimeout: 500,
      },
    );

  it('joins: coordinator, SFU, microphone', async () => {
    const audio = audioSession();
    const platform = fakePlatform({ audioSession: audio.session });
    const call = makeCall(platform);
    assert.equal(call.cid, 'agent:call-1');
    assert.equal(call.state.getLatestValue().callingState, 'idle');

    await call.join({ create: true });

    const state = call.state.getLatestValue();
    assert.equal(state.callingState, 'joined');
    assert.equal(state.isMuted, false);
    assert.equal(state.localParticipant?.userId, 'me');
    assert.equal(state.localParticipant?.publishesAudio, true);

    const [coordinatorJoin] = backend.coordinatorJoins;
    assert.equal(
      coordinatorJoin?.url.pathname,
      '/api/v2/video/call/agent/call-1/join',
    );
    assert.deepEqual(coordinatorJoin?.body, {
      create: true,
      location: 'FRA',
      e2ee: false,
    });

    const [join] = backend.joinRequests;
    assert.ok(join);
    assert.equal(join.token, 'sfu-token');
    assert.equal(join.unifiedSessionId, join.sessionId);
    assert.equal(join.fastReconnect, false);
    assert.equal(join.reconnectDetails, undefined);
    assert.deepEqual(join.capabilities, []);
    assert.deepEqual(join.preferredSubscribeOptions, []);
    // This package alone, until a UI SDK says which it is.
    assert.equal(join.clientDetails?.sdk?.type, SdkType.PLAIN_JAVASCRIPT);
    assert.equal(join.clientDetails?.os?.name, 'ios');
    assert.match(join.publisherSdp, /m=audio/);
    assert.doesNotMatch(join.publisherSdp, /m=video/);

    assert.equal(platform.microphones, 1);
    await waitFor(() => backend.twirpCalls('SetPublisher').length === 1);
    const [setPublisher] = backend.twirpCalls('SetPublisher');
    const tracks = (setPublisher?.body as { tracks: { trackType: string }[] })
      .tracks;
    assert.deepEqual(
      tracks.map((t) => t.trackType),
      ['TRACK_TYPE_AUDIO'],
    );
    assert.deepEqual(audio.calls, ['start']);

    // the ICE servers reach the peer connections
    assert.deepEqual(FakePeerConnection.created.at(-1)?.config.iceServers, [
      { urls: ['stun:stun.test'], username: 'u', credential: 'p' },
    ]);
    await call.leave();
  });

  it('joins muted, and unmutes later', async () => {
    const platform = fakePlatform();
    const call = makeCall(platform);
    await call.join({ muted: true });
    assert.equal(call.state.getLatestValue().isMuted, true);
    assert.equal(platform.microphones, 0);

    await call.setMuted(false);
    assert.equal(call.state.getLatestValue().isMuted, false);
    assert.equal(platform.microphones, 1);

    await call.setMuted(true);
    assert.equal(call.state.getLatestValue().isMuted, true);
    await waitFor(() =>
      backend
        .twirpCalls('UpdateMuteStates')
        .some((c) => JSON.stringify(c.body).includes('"muted":true')),
    );
    await call.leave();
  });

  it('keeps setMuted() before the join', async () => {
    const platform = fakePlatform();
    const call = makeCall(platform);
    await call.setMuted(true);
    await call.join();
    assert.equal(platform.microphones, 0);
    assert.equal(call.state.getLatestValue().isMuted, true);
    await call.leave();
  });

  it("doesn't turn the microphone on without send-audio", async () => {
    backend.capabilities = ['join-call'];
    const platform = fakePlatform();
    const call = makeCall(platform);
    await call.join();
    assert.equal(platform.microphones, 0);
    await call.leave();
  });

  it('stays on the call, muted, when the microphone fails', async () => {
    const platform = fakePlatform({
      getMicrophone: async () => {
        throw new Error('denied');
      },
    });
    const call = makeCall(platform);
    await call.join();
    assert.equal(call.state.getLatestValue().callingState, 'joined');
    assert.equal(call.state.getLatestValue().isMuted, true);
    await call.leave();
  });

  it('leaves at once while the microphone is still being asked for, and lets go of one allowed after', async () => {
    const asked: ((stream: FakeStream) => void)[] = [];
    const platform = fakePlatform({
      getMicrophone: () =>
        new Promise((resolve) => {
          asked.push(resolve as unknown as (stream: FakeStream) => void);
        }),
    });
    const call = makeCall(platform);
    await call.join({ muted: true });
    const unmuting = call.setMuted(false);
    // Taken back and asked for again, so a second start waits behind the first.
    const muting = call.setMuted(true);
    const again = call.setMuted(false);
    await waitFor(() => asked.length === 1);

    await call.leave();
    await Promise.all([unmuting, muting, again]);
    assert.equal(asked.length, 1, 'nothing asks again for a call left');
    assert.equal(call.state.getLatestValue().isMuted, true);

    const track = new FakeTrack();
    asked[0]!(new FakeStream([track]));
    await waitFor(() => track.readyState === 'ended');
    assert.equal(call.state.getLatestValue().isMuted, true);
    assert.equal(backend.twirpCalls('SetPublisher').length, 0);
  });

  it('turns the microphone off when its track ends by itself, and on again when asked', async () => {
    const tracks: FakeTrack[] = [];
    const platform = fakePlatform({
      getMicrophone: async () => {
        const track = new FakeTrack();
        tracks.push(track);
        return new FakeStream([track]) as unknown as MediaStream;
      },
    });
    const call = makeCall(platform);
    await call.join();
    assert.equal(call.state.getLatestValue().isMuted, false);

    // As a headset unplugged, or the permission taken back.
    tracks[0]!.end();
    await waitFor(() => call.state.getLatestValue().isMuted);
    assert.equal(
      call.state.getLatestValue().localParticipant?.publishesAudio,
      false,
    );

    await call.setMuted(false);
    assert.equal(tracks.length, 2);
    tracks[0]!.end();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(
      call.state.getLatestValue().isMuted,
      false,
      'the track before is no news',
    );
    await call.leave();
  });

  describe('the clone it publishes', () => {
    /** Unmutes with the SFU refusing it, and returns the clone that was to be sent. */
    const refused = async () => {
      const call = makeCall();
      await call.join({ muted: true });
      backend.refusePublisher = true;
      await assert.rejects(call.setMuted(false));
      assert.equal(call.state.getLatestValue().isMuted, true);
      const clones = FakeTrack.clones;
      assert.equal(clones.length, 1);
      return { call, clone: clones[0]! };
    };

    beforeEach(() => {
      FakeTrack.clones = [];
    });

    it('stops, the SFU refusing it, in a browser, where a live clone keeps the microphone open', async () => {
      const { call, clone } = await refused();
      assert.equal(clone.readyState, 'ended');
      await call.leave();
    });

    it('stops as a later one replaces it in a browser, and not on React Native', async () => {
      const replaced = async () => {
        FakeTrack.clones = [];
        const call = makeCall();
        await call.join();
        const stream = new FakeStream() as unknown as MediaStream;
        await call['publish'](stream, TrackType.AUDIO);
        const states = FakeTrack.clones.map(({ readyState }) => readyState);
        await call.leave();
        return states;
      };
      assert.deepEqual(await replaced(), ['ended', 'live']);
      await withNavigator({ product: 'ReactNative' }, async () => {
        assert.deepEqual(await replaced(), ['live', 'live']);
      });
    });

    it('is left alone, the SFU refusing it, on React Native, where stopping it stops its source', async () => {
      await withNavigator({ product: 'ReactNative' }, async () => {
        const { call, clone } = await refused();
        assert.equal(clone.readyState, 'live');
        assert.ok(
          FakePeerConnection.created.every((pc) =>
            pc.transceivers.every(({ sender }) => sender.track === null),
          ),
          'but nothing sends it',
        );
        await call.leave();
        assert.equal(clone.readyState, 'ended');
      });
    });
  });

  describe('a microphone the system mutes and unmutes, as for Siri', () => {
    /** Joins as `userAgent`, unmutes the device's track, and returns what its sender was given. */
    const interrupted = async (
      userAgent: string,
      visibilityState: DocumentVisibilityState,
    ) => {
      const track = new FakeTrack();
      const given: (FakeTrack | null)[] = [];
      let sent: FakeTrack | null = null;
      const scope = globalThis as { document?: unknown };
      const call = makeCall(
        fakePlatform({
          getMicrophone: async () =>
            new FakeStream([track]) as unknown as MediaStream,
        }),
      );
      await withNavigator({ userAgent }, async () => {
        await call.join();
        const sender = FakePeerConnection.created
          .flatMap((pc) => pc.transceivers)
          .find(({ sender: { track: each } }) => each !== null)!.sender;
        sent = sender.track;
        const replaceTrack = sender.replaceTrack;
        sender.replaceTrack = async (next) => {
          given.push(next);
          await replaceTrack(next);
        };
        scope.document = { visibilityState };
        try {
          track.dispatchEvent(new Event('mute'));
          track.dispatchEvent(new Event('unmute'));
          await new Promise((resolve) => setTimeout(resolve, 20));
        } finally {
          delete scope.document;
        }
      });
      assert.equal(call.state.getLatestValue().isMuted, false);
      await call.leave();
      return { given, sent };
    };
    const SAFARI =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
    const CHROME =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

    it('is taken off its sender and put back in WebKit, whose encoder can stay stalled', async () => {
      const { given, sent } = await interrupted(SAFARI, 'visible');
      assert.deepEqual(given, [null, sent]);
    });

    it('is left alone while the page is hidden, and in other browsers', async () => {
      assert.deepEqual((await interrupted(SAFARI, 'hidden')).given, []);
      assert.deepEqual((await interrupted(CHROME, 'visible')).given, []);
    });
  });

  it('starts the audio session before the microphone', async () => {
    const order: string[] = [];
    const platform = fakePlatform({
      audioSession: {
        start: async () => {
          order.push('audio session');
        },
        stop: async () => undefined,
      },
    });
    const getMicrophone = platform.getMicrophone.bind(platform);
    platform.getMicrophone = async (constraints) => {
      order.push('microphone');
      return getMicrophone(constraints);
    };
    const call = makeCall(platform);
    await call.join();
    assert.deepEqual(order, ['audio session', 'microphone']);
    await call.leave();
  });

  it('fails the join with the audio session error, and leaves nothing open', async () => {
    const failure = new Error('audio focus refused');
    const calls: string[] = [];
    const platform = fakePlatform({
      audioSession: {
        start: async () => {
          calls.push('start');
          throw failure;
        },
        stop: async () => {
          calls.push('stop');
        },
      },
    });
    const call = makeCall(platform);
    await assert.rejects(call.join(), (err) => err === failure);

    assert.equal(call.state.getLatestValue().callingState, 'left');
    assert.equal(platform.microphones, 0);
    // the session never started, so it isn't stopped
    assert.deepEqual(calls, ['start']);
    const ws = backend.socket;
    assert.equal(ws.closedWith?.code, 1000);
    assert.equal(ws.requests('leaveCallRequest').length, 1);
    assert.ok(FakePeerConnection.created.every((pc) => pc.closed));
    assert.deepEqual(backend.sockets.length, 1);
  });

  it('a leave while the audio session starts wins, and stops the session', async () => {
    const calls: string[] = [];
    let started: () => void = () => undefined;
    const platform = fakePlatform({
      audioSession: {
        start: () => {
          calls.push('start');
          return new Promise<void>((resolve) => (started = resolve));
        },
        stop: async () => {
          calls.push('stop');
        },
      },
    });
    const call = makeCall(platform);
    const joining = call.join();
    await waitFor(() => calls.length === 1);
    await call.leave();
    started();
    await joining;

    assert.equal(call.state.getLatestValue().callingState, 'left');
    assert.equal(platform.microphones, 0);
    assert.deepEqual(calls, ['start', 'stop']);
  });

  it('a leave asked for as the join lands leaves no audio session behind', async () => {
    const calls: string[] = [];
    let started: () => void = () => undefined;
    const platform = fakePlatform({
      audioSession: {
        // held until the leave is over, as a slow native start would be
        start: () => {
          calls.push('start');
          return new Promise<void>((resolve) => (started = resolve));
        },
        stop: async () => {
          calls.push('stop');
        },
      },
    });
    const call = makeCall(platform);
    const joining = call.join();
    // joined, but the join's own steps after it (the peer connections) still to run
    await waitFor(() => call.state.getLatestValue().callingState === 'joined');
    await call.leave();
    started();
    await joining;

    assert.equal(call.state.getLatestValue().callingState, 'left');
    assert.equal(
      calls.filter((c) => c === 'start').length,
      calls.filter((c) => c === 'stop').length,
      `every start is stopped: ${calls.join(', ')}`,
    );
  });

  it('leaves: announces the leave, stops the audio session, and rejects a second leave', async () => {
    const audio = audioSession();
    const call = makeCall(fakePlatform({ audioSession: audio.session }));
    await call.join();
    const ws = backend.socket;

    await call.leave({ reason: 'done' });
    assert.equal(call.state.getLatestValue().callingState, 'left');
    assert.deepEqual(call.state.getLatestValue().participants, []);
    const [leave] = ws.requests('leaveCallRequest');
    assert.equal(leave?.leaveCallRequest.reason, 'done');
    assert.equal(ws.closedWith?.code, 1000);
    assert.deepEqual(audio.calls, ['start', 'stop']);
    assert.ok(FakePeerConnection.created.every((pc) => pc.closed));

    await assert.rejects(call.leave(), {
      message: 'Cannot leave call that has already been left.',
    });
    assert.equal(call.state.getLatestValue().callingState, 'left');
  });

  it('a leave asked for while another is under way waits for it', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    const ws = backend.socket;
    await Promise.all([
      call.leave({ reason: 'first' }),
      call.leave({ reason: 'second' }),
    ]);
    assert.equal(call.state.getLatestValue().callingState, 'left');
    assert.deepEqual(
      ws.requests('leaveCallRequest').map((r) => r.leaveCallRequest.reason),
      ['first'],
    );
  });

  it('a leave before the join leaves, and a second one rejects', async () => {
    const call = makeCall();
    await call.leave();
    assert.equal(call.state.getLatestValue().callingState, 'left');
    await assert.rejects(call.leave(), /already been left/);
  });

  it('gives a join asked for while another is under way that one, as stream-video-js does', async () => {
    const audio = audioSession();
    const platform = fakePlatform({ audioSession: audio.session });
    const call = makeCall(platform);
    const first = call.join();
    const second = call.join();
    assert.equal(first, second);
    await Promise.all([first, second]);
    assert.equal(backend.coordinatorJoins.length, 1);
    assert.equal(platform.microphones, 1);
    assert.deepEqual(audio.calls, ['start']);
    await call.leave();
  });

  it('refuses a second join while joined', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    await assert.rejects(call.join(), /Illegal State/);
    await call.leave();
  });

  it('rejoins with a new session when the SFU socket drops', async () => {
    const audio = audioSession();
    const platform = fakePlatform({ audioSession: audio.session });
    const call = makeCall(platform);
    await call.join();
    const [first] = backend.joinRequests;
    assert.ok(first);

    backend.sockets[0]!.close(1006, 'abnormal');
    await waitFor(() => backend.joinRequests.length === 2);
    await waitFor(() => call.state.getLatestValue().callingState === 'joined');

    const rejoin = backend.joinRequests[1]!;
    assert.notEqual(rejoin.sessionId, first.sessionId);
    assert.equal(rejoin.unifiedSessionId, first.unifiedSessionId);
    // FAST is handled as REJOIN
    assert.equal(
      rejoin.reconnectDetails?.strategy,
      WebsocketReconnectStrategy.REJOIN,
    );
    assert.equal(rejoin.reconnectDetails?.previousSessionId, first.sessionId);
    assert.equal(rejoin.reconnectDetails?.reconnectAttempt, 1);
    assert.deepEqual(
      rejoin.reconnectDetails?.announcedTracks.map((t) => t.trackType),
      [TrackType.AUDIO],
    );
    assert.equal(backend.coordinatorJoins.length, 2);

    // the microphone is published again on the new publisher
    await waitFor(() => backend.twirpCalls('SetPublisher').length === 2);
    assert.equal(platform.microphones, 1);
    // a rejoin doesn't start the audio session again
    assert.deepEqual(audio.calls, ['start']);
    await call.leave();
  });

  it('migrates on goAway', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    const first = backend.socket;
    backend.edge = 'sfu-2';

    first.emit({ oneofKind: 'goAway', goAway: { reason: 0 } });
    await waitFor(() => backend.joinRequests.length === 2);
    // `performJoin` moves MIGRATING on to JOINING, as in stream-video-js
    assert.equal(call.state.getLatestValue().callingState, 'joining');
    const migrate = backend.joinRequests[1]!;
    assert.equal(
      migrate.reconnectDetails?.strategy,
      WebsocketReconnectStrategy.MIGRATE,
    );
    assert.equal(migrate.reconnectDetails?.fromSfuId, 'sfu-1');
    assert.equal(migrate.sessionId, backend.joinRequests[0]!.sessionId);
    assert.deepEqual(backend.coordinatorJoins[1]?.body, {
      migrating_from: 'sfu-1',
      migrating_from_list: ['sfu-1'],
      location: 'FRA',
      e2ee: false,
    });

    first.emit({
      oneofKind: 'participantMigrationComplete',
      participantMigrationComplete: {},
    });
    await waitFor(() => call.state.getLatestValue().callingState === 'joined');
    await waitFor(() => first.closedWith !== undefined);
    assert.deepEqual(first.closedWith, {
      code: 1000,
      reason: 'js-client: Migrating away',
    });
    await call.leave();
  });

  it('leaves when the SFU says to disconnect', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    backend.socket.emit({
      oneofKind: 'error',
      error: {
        error: {
          code: ErrorCode.PARTICIPANT_SIGNAL_LOST,
          message: 'bye',
          shouldRetry: false,
        },
        reconnectStrategy: WebsocketReconnectStrategy.DISCONNECT,
      },
    });
    await waitFor(() => call.state.getLatestValue().callingState === 'left');
  });

  it('ends the call when the SFU ends it', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    backend.socket.emit({ oneofKind: 'callEnded', callEnded: { reason: 1 } });
    await waitFor(() => call.state.getLatestValue().callingState === 'left');
  });

  it('goes offline with the network and rejoins once it is back', async () => {
    const platform = fakePlatform();
    const call = makeCall(platform);
    await call.join({ muted: true });

    platform.setOnline(false);
    assert.equal(call.state.getLatestValue().callingState, 'offline');
    backend.sockets[0]!.close(1006, 'network');
    assert.equal(backend.joinRequests.length, 1);

    platform.setOnline(true);
    await waitFor(() => backend.joinRequests.length === 2);
    await waitFor(() => call.state.getLatestValue().callingState === 'joined');
    const rejoin = backend.joinRequests[1]!;
    assert.equal(
      rejoin.reconnectDetails?.strategy,
      WebsocketReconnectStrategy.REJOIN,
    );
    assert.equal(rejoin.reconnectDetails?.reason, 'network_back_online');
    await call.leave();
  });

  it('shows remote participants as they join and leave', async () => {
    const call = makeCall();
    await call.join({ muted: true });
    const participant = Participant.create({
      userId: 'agent',
      sessionId: 'agent-session',
      publishedTracks: [TrackType.AUDIO],
      trackLookupPrefix: 'agent',
      name: 'Agent',
    });
    backend.socket.emit({
      oneofKind: 'participantJoined',
      participantJoined: { callCid: call.cid, participant, isPinned: false },
    });
    await waitFor(() => call.state.getLatestValue().participants.length === 2);
    const agent = call.state
      .getLatestValue()
      .participants.find((p) => !p.isLocal);
    assert.equal(agent?.name, 'Agent');
    assert.equal(agent?.publishesAudio, true);

    backend.socket.emit({
      oneofKind: 'participantLeft',
      participantLeft: { callCid: call.cid, participant },
    });
    await waitFor(() => call.state.getLatestValue().participants.length === 1);
    await call.leave();
  });

  it("hands remote participants' audio to the platform, and takes it back", async () => {
    const platform = fakePlatform();
    const call = makeCall(platform);
    await call.join({ muted: true });
    const participant = Participant.create({
      userId: 'agent',
      sessionId: 'agent-session',
      publishedTracks: [TrackType.AUDIO],
      trackLookupPrefix: 'agent',
    });
    backend.socket.emit({
      oneofKind: 'participantJoined',
      participantJoined: { callCid: call.cid, participant, isPinned: false },
    });
    await waitFor(() => call.state.getLatestValue().participants.length === 2);

    // the subscriber is the first peer connection still open (the generic SDP ones are closed)
    const subscriberPc = FakePeerConnection.created.find((pc) => !pc.closed)!;
    const stream = new FakeStream();
    stream.id = 'agent:TRACK_TYPE_AUDIO';
    const event = Object.assign(new Event('track'), {
      streams: [stream],
      track: stream.getAudioTracks()[0],
    });
    subscriberPc.dispatchEvent(event);

    await waitFor(() => platform.attached.includes('agent-session'));
    const agent = call.state
      .getLatestValue()
      .participants.find((p) => !p.isLocal);
    assert.equal(agent?.audioStream, stream as unknown as MediaStream);

    await call.leave();
    assert.deepEqual(platform.attached, []);
  });

  it('a leave while joining wins over the join', async (t) => {
    useFakeClock(t, { autoAdvance: true });
    backend.holdJoinResponse = true;
    const call = makeCall();
    const joining = call.join();
    await waitFor(() => backend.joinRequests.length === 1);
    await call.leave();
    await joining.catch(() => undefined);
    assert.equal(call.state.getLatestValue().callingState, 'left');
  });
  describe('audio playback', () => {
    it('keeps playback unlocked from the join, and disposes of it as the call is left', async () => {
      const playback = fakeAudioPlayback();
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      await call.join();
      assert.equal(playback.calls[0], 'keepUnlocked');
      assert.ok(!playback.calls.includes('releaseUnlock'));

      await call.leave();
      // the microphone stops after it: the silent element is gone by then, as in stream-video-js
      assert.deepEqual(playback.calls.slice(-2), [
        'dispose',
        'microphoneReleased',
      ]);
    });

    it('lets go of the unlock when the join fails', async () => {
      const playback = fakeAudioPlayback();
      backend.coordinatorFailure = {
        status: 403,
        body: { code: 17, message: 'not allowed', unrecoverable: true },
      };
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      await assert.rejects(call.join(), /not allowed/);
      assert.deepEqual(playback.calls, ['keepUnlocked', 'releaseUnlock']);
    });

    it('keeps the unlock of a joined call that is asked to join again', async () => {
      const playback = fakeAudioPlayback();
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      await call.join();
      playback.calls.length = 0;

      // Refused, as stream-video-js refuses it, before anything about the live call changes.
      await assert.rejects(call.join(), /shall be called only once/);
      assert.ok(
        !playback.calls.includes('releaseUnlock'),
        `the live call is still unlocked: ${playback.calls.join(', ')}`,
      );
      await call.leave();
    });

    it('hands the playback the call settings, and tells it when they change', async () => {
      backend.extraOpts = { audio: { play_silence: false } };
      let context: AudioPlaybackContext | undefined;
      const call = makeCall(
        fakePlatform({
          createAudioPlayback: (c) => {
            context = c;
            return fakeAudioPlayback();
          },
        }),
      );
      let changes = 0;
      context!.watchCallSettings(() => changes++);
      assert.equal(context!.callSettings(), undefined);

      await call.join();
      assert.deepEqual(context!.callSettings()?.extra_opts, {
        audio: { play_silence: false },
      });
      assert.ok(changes > 0);
      await call.leave();
    });

    it('says when the browser blocks the agent, plays it on resumeAudio, and picks the output', async () => {
      const playback = fakeAudioPlayback();
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      assert.equal(call.state.getLatestValue().isAudioBlocked, false);

      playback.state.partialNext({ isBlocked: true });
      assert.equal(call.state.getLatestValue().isAudioBlocked, true);

      await call.resumeAudio();
      assert.equal(call.state.getLatestValue().isAudioBlocked, false);

      await call.setAudioOutput('headset');
      assert.equal(call.state.getLatestValue().audioOutput, 'headset');
      assert.deepEqual(playback.calls, ['resume', 'output:headset']);
    });

    it('plays what the browser blocked once the microphone is on, which allows it', async () => {
      const playback = fakeAudioPlayback();
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      await call.join({ muted: true });
      await call.setMuted(false);
      assert.ok(!playback.calls.includes('resume'), 'nothing was blocked');
      await call.setMuted(true);

      playback.state.partialNext({ isBlocked: true });
      await call.setMuted(false);
      assert.equal(playback.calls.filter((c) => c === 'resume').length, 1);
      assert.equal(call.state.getLatestValue().isAudioBlocked, false);
      await call.leave();
    });

    it('plays nothing itself where the platform plays the call, and can not pick an output there', async () => {
      const platform = fakePlatform();
      delete (platform as Partial<typeof platform>).createAudioPlayback;
      const call = makeCall(platform);
      await call.resumeAudio();
      assert.equal(call.remoteAudioLevel('agent-session'), null);
      await assert.rejects(call.setAudioOutput('headset'), {
        name: 'ConfigurationError',
      });
      await call.join();
      await call.leave();
    });

    it('tells the playback once the microphone is let go of', async () => {
      const playback = fakeAudioPlayback();
      const call = makeCall(
        fakePlatform({ createAudioPlayback: () => playback }),
      );
      await call.join();
      assert.ok(!playback.calls.includes('microphoneReleased'));

      await call.setMuted(true);
      assert.equal(
        playback.calls.filter((c) => c === 'microphoneReleased').length,
        1,
      );
      await call.leave();
    });
  });
});
