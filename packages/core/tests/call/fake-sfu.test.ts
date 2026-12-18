import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { RpcError } from '@protobuf-ts/runtime-rpc';
import { TwirpFetchTransport } from '@protobuf-ts/twirp-transport';

import {
  SfuEvent,
  SfuRequest,
} from '../../src/generated/sfu/video/sfu/event/events.js';
import { SendStatsRequest } from '../../src/generated/sfu/video/sfu/signal_rpc/signal.js';
import { SignalServerClient } from '../../src/generated/sfu/video/sfu/signal_rpc/signal.client.js';
import {
  ErrorCode,
  FakeStreamBackend,
  PeerType,
  TrackType,
  WebsocketReconnectStrategy,
  answerSdp,
  participant,
  sfuEvents,
  subscriberOfferSdp,
  type EventPayload,
} from '../helpers/fake-sfu.js';

/*
 * The fake backend's own behaviour, against plain clients: `fetch`, the WebSocket Node ships,
 * and the Twirp client protobuf-ts generates (the one stream-video-js's rpc/createClient.ts
 * builds). These run today; the scenarios that need the call client are in the other files.
 */

type Kind = Exclude<EventPayload['oneofKind'], undefined>;

/** A bare SFU socket client. */
class Client {
  readonly events: SfuEvent[] = [];
  readonly closed: Promise<{ code: number; reason: string }>;
  private readonly waiters = new Set<() => void>();

  private constructor(readonly ws: WebSocket) {
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('message', (e) => {
      this.events.push(
        SfuEvent.fromBinary(new Uint8Array(e.data as ArrayBuffer)),
      );
      for (const waiter of [...this.waiters]) waiter();
    });
    this.closed = new Promise((resolve) =>
      ws.addEventListener('close', (e) =>
        resolve({ code: e.code, reason: e.reason }),
      ),
    );
  }

  static async open(url: string): Promise<Client> {
    const ws = new WebSocket(url);
    const client = new Client(ws);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('socket error')));
    });
    return client;
  }

  send(payload: SfuRequest['requestPayload']) {
    this.ws.send(
      SfuRequest.toBinary(
        SfuRequest.create({ requestPayload: payload }),
      ) as Uint8Array<ArrayBuffer>,
    );
  }

  of(kind: Kind) {
    return this.events.filter((e) => e.eventPayload.oneofKind === kind);
  }

  next(kind: Kind, n = 1, timeoutMs = 2000): Promise<SfuEvent> {
    return new Promise((resolve, reject) => {
      const check = () => {
        const event = this.of(kind)[n - 1];
        if (!event) return;
        clearTimeout(timer);
        this.waiters.delete(check);
        resolve(event);
      };
      const timer = setTimeout(() => {
        this.waiters.delete(check);
        reject(new Error(`no ${kind} #${n}`));
      }, timeoutMs);
      this.waiters.add(check);
      check();
    });
  }
}

const joinRequest = (sessionId: string, extra: Record<string, unknown> = {}) =>
  ({
    oneofKind: 'joinRequest',
    joinRequest: {
      token: 'sfu-token-1',
      sessionId,
      unifiedSessionId: '',
      subscriberSdp: 'v=0',
      publisherSdp: 'v=0',
      fastReconnect: false,
      preferredPublishOptions: [],
      preferredSubscribeOptions: [],
      capabilities: [],
      source: 0,
      ...extra,
    },
  }) as SfuRequest['requestPayload'];

const wsUrl = (fake: FakeStreamBackend, edge = 'sfu-1', sessionId = 's1') =>
  `${fake.wsEndpoint(edge)}?${new URLSearchParams({
    attempt: '0',
    user_id: 'alice',
    api_key: fake.apiKey,
    user_session_id: sessionId,
    cid: 'agent:call-1',
  })}`;

const signalClient = (
  fake: FakeStreamBackend,
  edge = 'sfu-1',
  sendJson = true,
) =>
  new SignalServerClient(
    new TwirpFetchTransport({
      baseUrl: fake.sfuUrl(edge),
      sendJson,
      meta: { Authorization: 'Bearer sfu-token-1' },
      jsonOptions: { ignoreUnknownFields: true },
    }),
  );

describe('fake Stream backend', () => {
  let fake: FakeStreamBackend;
  const clients: Client[] = [];

  beforeEach(async () => {
    fake = await FakeStreamBackend.start();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.ws.close();
    await fake.close();
  });

  const open = async (url: string) => {
    const client = await Client.open(url);
    clients.push(client);
    return client;
  };

  describe('coordinator', () => {
    it('answers a join with credentials for one of its SFUs, stats options and ICE servers', async () => {
      const response = await fetch(
        `${fake.coordinatorUrl}/api/v2/video/call/agent/call-1/join?api_key=${fake.apiKey}`,
        {
          method: 'POST',
          headers: {
            Authorization: 'user-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ create: true, location: 'AMS' }),
        },
      );
      assert.equal(response.status, 201);
      const body = (await response.json()) as Record<string, any>;
      assert.deepEqual(body.credentials.server, {
        url: fake.sfuUrl('sfu-1'),
        ws_endpoint: fake.wsEndpoint('sfu-1'),
        edge_name: 'sfu-1',
      });
      assert.equal(body.credentials.token, 'sfu-token-1');
      assert.deepEqual(body.credentials.ice_servers, [
        {
          urls: ['turn:turn.fake:3478'],
          username: 'turn-user',
          password: 'turn-pass',
        },
      ]);
      assert.deepEqual(body.stats_options, {
        reporting_interval_ms: 10000,
        enable_rtc_stats: true,
      });
      assert.equal(body.call.cid, 'agent:call-1');

      const [join] = fake.joins;
      assert.ok(join);
      assert.equal(join.path, '/api/v2/video/call/agent/call-1/join');
      assert.equal(join.type, 'agent');
      assert.equal(join.id, 'call-1');
      assert.equal(join.query.get('api_key'), fake.apiKey);
      assert.equal(join.headers.authorization, 'user-token');
      assert.deepEqual(join.body, { create: true, location: 'AMS' });
      assert.equal(join.edge, 'sfu-1');
    });

    it('serves the join under /video/call too', async () => {
      const response = await fetch(
        `${fake.coordinatorUrl}/video/call/agent/call-1/join`,
        {
          method: 'POST',
          body: '{}',
        },
      );
      assert.equal(response.status, 201);
      assert.equal(fake.joins[0]?.path, '/video/call/agent/call-1/join');
    });

    it('hands out the first SFU that migrating_from_list does not exclude, else the last', async () => {
      const join = async (body: unknown) => {
        const response = await fetch(
          `${fake.coordinatorUrl}/api/v2/video/call/agent/c/join`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
        );
        return ((await response.json()) as any).credentials.server
          .edge_name as string;
      };
      assert.equal(await join({}), 'sfu-1');
      assert.equal(
        await join({ migrating_from: 'sfu-1', migrating_from_list: ['sfu-1'] }),
        'sfu-2',
      );
      assert.equal(
        await join({ migrating_from_list: ['sfu-1', 'sfu-2'] }),
        'sfu-3',
      );
      assert.equal(
        await join({ migrating_from_list: ['sfu-1', 'sfu-2', 'sfu-3'] }),
        'sfu-3',
      );
    });

    it('can refuse, delay or drop a join', async () => {
      fake.onJoin = (_join, calls) => {
        if (calls === 1) {
          return {
            status: 400,
            body: { code: 4, message: 'bad', unrecoverable: true },
          };
        }
        if (calls === 2) return { delayMs: 150 };
        return { drop: true };
      };
      const url = `${fake.coordinatorUrl}/api/v2/video/call/agent/c/join`;
      const refused = await fetch(url, { method: 'POST', body: '{}' });
      assert.equal(refused.status, 400);
      assert.deepEqual(await refused.json(), {
        code: 4,
        message: 'bad',
        unrecoverable: true,
      });

      const started = Date.now();
      const delayed = await fetch(url, { method: 'POST', body: '{}' });
      assert.equal(delayed.status, 201);
      assert.ok(Date.now() - started >= 140);

      await assert.rejects(fetch(url, { method: 'POST', body: '{}' }));
      assert.equal(fake.joins.length, 3);
    });
  });

  describe('location hint', () => {
    it('answers a HEAD with X-Amz-Cf-Pop', async () => {
      const response = await fetch(fake.hintUrl, { method: 'HEAD' });
      assert.equal(response.headers.get('x-amz-cf-pop'), 'AMS1-P2');
      assert.deepEqual(
        fake.hints.map((h) => h.method),
        ['HEAD'],
      );
    });

    it('can leave the header out, or answer late', async () => {
      fake.hintPop = undefined;
      fake.hintDelayMs = 150;
      const started = Date.now();
      const response = await fetch(fake.hintUrl, { method: 'HEAD' });
      assert.equal(response.headers.get('x-amz-cf-pop'), null);
      assert.ok(Date.now() - started >= 140);
    });

    it('can pick the header per request', async () => {
      fake.hintPopFor = (n) => (n === 1 ? undefined : 'LHR50-C1');
      const first = await fetch(fake.hintUrl, { method: 'HEAD' });
      const second = await fetch(fake.hintUrl, { method: 'HEAD' });
      assert.equal(first.headers.get('x-amz-cf-pop'), null);
      assert.equal(second.headers.get('x-amz-cf-pop'), 'LHR50-C1');
    });
  });

  describe('SFU socket', () => {
    it('records the URL parameters and answers joinRequest with a joinResponse', async () => {
      const client = await open(wsUrl(fake));
      client.send(joinRequest('s1'));
      const event = await client.next('joinResponse');
      assert.equal(event.eventPayload.oneofKind, 'joinResponse');
      if (event.eventPayload.oneofKind !== 'joinResponse') return;
      const { joinResponse } = event.eventPayload;
      assert.equal(joinResponse.reconnected, false);
      assert.equal(joinResponse.fastReconnectDeadlineSeconds, 30);
      assert.deepEqual(
        joinResponse.publishOptions.map((o) => o.trackType),
        [TrackType.AUDIO, TrackType.VIDEO],
      );
      assert.deepEqual(
        joinResponse.callState?.participants.map((p) => [
          p.userId,
          p.sessionId,
        ]),
        [['alice', 's1']],
      );

      const socket = fake.socket;
      assert.equal(socket.edge, 'sfu-1');
      assert.deepEqual(Object.fromEntries(socket.query), {
        attempt: '0',
        user_id: 'alice',
        api_key: fake.apiKey,
        user_session_id: 's1',
        cid: 'agent:call-1',
      });
      assert.equal(socket.sessionId, 's1');
      assert.equal(socket.requests('joinRequest')[0]?.token, 'sfu-token-1');
    });

    it('answers fast-reconnect joins as reconnected', async () => {
      const client = await open(wsUrl(fake));
      client.send(joinRequest('s1', { fastReconnect: true }));
      const event = await client.next('joinResponse');
      assert.ok(
        event.eventPayload.oneofKind === 'joinResponse' &&
          event.eventPayload.joinResponse.reconnected,
      );
    });

    it('lists remote participants in the call state', async () => {
      fake.joinBehaviour = (socket) => {
        socket.remoteParticipants = [
          participant({ userId: 'agent', sessionId: 'a1' }),
        ];
        return { kind: 'accept' };
      };
      const client = await open(wsUrl(fake));
      client.send(joinRequest('s1'));
      const event = await client.next('joinResponse');
      assert.ok(event.eventPayload.oneofKind === 'joinResponse');
      if (event.eventPayload.oneofKind !== 'joinResponse') return;
      assert.deepEqual(
        event.eventPayload.joinResponse.callState?.participants.map(
          (p) => p.userId,
        ),
        ['alice', 'agent'],
      );
    });

    it('can refuse a join with an error event, or never answer it', async () => {
      fake.joinBehaviour = (socket) =>
        socket.index === 1
          ? {
              kind: 'refuse',
              code: ErrorCode.SFU_FULL,
              strategy: WebsocketReconnectStrategy.MIGRATE,
            }
          : { kind: 'ignore' };
      const first = await open(wsUrl(fake));
      first.send(joinRequest('s1'));
      const event = await first.next('error');
      assert.deepEqual(event.eventPayload, {
        oneofKind: 'error',
        error: {
          error: {
            code: ErrorCode.SFU_FULL,
            message: 'SFU_FULL',
            shouldRetry: false,
          },
          reconnectStrategy: WebsocketReconnectStrategy.MIGRATE,
        },
      });

      const second = await open(wsUrl(fake, 'sfu-1', 's2'));
      second.send(joinRequest('s2'));
      await fake.socket.waitForRequest('joinRequest');
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(second.events.length, 0);
    });

    it('follows a joinResponse with the events it is told to, in the same turn', async () => {
      fake.joinBehaviour = () => ({
        kind: 'accept',
        followUp: [sfuEvents.subscriberOffer(subscriberOfferSdp(['t1']), 1)],
      });
      const client = await open(wsUrl(fake));
      client.send(joinRequest('s1'));
      await client.next('subscriberOffer');
      assert.deepEqual(
        client.events.map((e) => e.eventPayload.oneofKind),
        ['joinResponse', 'subscriberOffer'],
      );
    });

    it('delays a joinResponse when told to', async () => {
      fake.joinBehaviour = () => ({ kind: 'accept', delayMs: 150 });
      const client = await open(wsUrl(fake));
      const started = Date.now();
      client.send(joinRequest('s1'));
      await client.next('joinResponse');
      assert.ok(Date.now() - started >= 140);
    });

    it('answers health checks until told to stop', async () => {
      const client = await open(wsUrl(fake));
      client.send({ oneofKind: 'healthCheckRequest', healthCheckRequest: {} });
      await client.next('healthCheckResponse');
      fake.socket.answerHealthChecks = false;
      client.send({ oneofKind: 'healthCheckRequest', healthCheckRequest: {} });
      await fake.socket.waitForRequest('healthCheckRequest', 2);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(client.of('healthCheckResponse').length, 1);
      assert.equal(fake.socket.requests('healthCheckRequest').length, 2);
    });

    it('records leaveCallRequest', async () => {
      const client = await open(wsUrl(fake));
      client.send({
        oneofKind: 'leaveCallRequest',
        leaveCallRequest: { sessionId: 's1', reason: 'bye' },
      });
      const leave = await fake.socket.waitForRequest('leaveCallRequest');
      assert.deepEqual(leave, { sessionId: 's1', reason: 'bye' });
    });

    it('pushes every event the scenarios need, as binary SfuEvents', async () => {
      const client = await open(wsUrl(fake));
      await fake.waitForSocket();
      const p = participant({ userId: 'agent', sessionId: 'a1' });
      const pushed: EventPayload[] = [
        sfuEvents.participantJoined('agent:call-1', p),
        sfuEvents.participantLeft('agent:call-1', p),
        sfuEvents.subscriberOffer(subscriberOfferSdp(['t1']), 7),
        sfuEvents.iceTrickle(PeerType.SUBSCRIBER, {
          candidate: 'candidate:1',
          sdpMid: '0',
        }),
        sfuEvents.iceRestart(PeerType.PUBLISHER_UNSPECIFIED),
        sfuEvents.error(
          ErrorCode.PARTICIPANT_SIGNAL_LOST,
          'lost',
          WebsocketReconnectStrategy.REJOIN,
        ),
        sfuEvents.goAway(),
        sfuEvents.callEnded(),
        sfuEvents.changePublishQuality(),
        sfuEvents.audioLevelChanged([
          { userId: 'agent', sessionId: 'a1', level: 0.5, isSpeaking: true },
        ]),
        sfuEvents.dominantSpeakerChanged('agent', 'a1'),
        sfuEvents.participantMigrationComplete(),
      ];
      for (const payload of pushed) fake.socket.send(payload);
      await client.next('participantMigrationComplete');
      assert.deepEqual(
        client.events.map((e) => e.eventPayload),
        pushed,
      );
    });

    it('closes with a code, or drops without one', async () => {
      const first = await open(wsUrl(fake));
      await fake.waitForSocket(1);
      fake.sockets[0]?.close(4002, 'go away');
      assert.deepEqual(await first.closed, { code: 4002, reason: 'go away' });
      const closed = await fake.sockets[0]?.closed;
      assert.equal(closed?.code, 4002);
      assert.equal(closed?.byServer, true);

      const second = await open(wsUrl(fake, 'sfu-1', 's2'));
      await fake.waitForSocket(2);
      fake.sockets[1]?.drop();
      assert.equal((await second.closed).code, 1006);
    });

    it('records the close code the client sends', async () => {
      const client = await open(wsUrl(fake));
      await fake.waitForSocket();
      client.ws.close(4001, 'unhealthy');
      const closed = await fake.socket.closed;
      assert.equal(closed.code, 4001);
      assert.equal(closed.reason, 'unhealthy');
      assert.equal(closed.byServer, false);
    });

    it('refuses sockets on unknown paths', async () => {
      const ws = new WebSocket(
        `${fake.coordinatorUrl.replace('http', 'ws')}/nope`,
      );
      const outcome = await new Promise<string>((resolve) => {
        ws.addEventListener('open', () => resolve('open'));
        ws.addEventListener('error', () => resolve('error'));
      });
      assert.equal(outcome, 'error');
    });
  });

  describe('Twirp', () => {
    for (const sendJson of [true, false]) {
      const encoding = sendJson ? 'JSON' : 'protobuf';

      it(`answers SetPublisher in ${encoding} with an answer to its offer, and records it`, async () => {
        const client = signalClient(fake, 'sfu-1', sendJson);
        const offer = subscriberOfferSdp(['t1']).replace(
          'a=sendonly',
          'a=sendonly',
        );
        const { response } = await client.setPublisher({
          sessionId: 's1',
          sdp: offer,
          tracks: [
            {
              trackId: 't1',
              trackType: TrackType.AUDIO,
              layers: [],
              mid: '0',
              stereo: false,
              dtx: true,
              red: true,
              muted: false,
              codec: undefined,
              publishOptionId: 1,
              selfSubAudioVideo: false,
            } as never,
          ],
        });
        assert.equal(response.sdp, answerSdp(offer));
        assert.equal(response.sessionId, 's1');

        const [call] = fake.calls('SetPublisher');
        assert.ok(call);
        assert.equal(call.edge, 'sfu-1');
        assert.equal(
          call.contentType,
          sendJson ? 'application/json' : 'application/protobuf',
        );
        assert.equal(call.headers.authorization, 'Bearer sfu-token-1');
        assert.equal(call.request.sessionId, 's1');
        assert.equal(call.request.tracks[0]?.trackType, TrackType.AUDIO);
        assert.equal(call.request.tracks[0]?.dtx, true);
      });
    }

    it('records every method the client uses', async () => {
      const client = signalClient(fake);
      await client.sendAnswer({
        sessionId: 's1',
        peerType: PeerType.SUBSCRIBER,
        sdp: 'answer',
        negotiationId: 3,
      });
      await client.iceTrickle({
        sessionId: 's1',
        peerType: PeerType.SUBSCRIBER,
        iceCandidate: '{"candidate":"c"}',
      });
      await client.iceRestart({
        sessionId: 's1',
        peerType: PeerType.SUBSCRIBER,
      });
      await client.updateSubscriptions({ sessionId: 's1', tracks: [] });
      await client.updateMuteStates({
        sessionId: 's1',
        muteStates: [{ trackType: TrackType.AUDIO, muted: true }],
      });
      await client.sendStats(
        SendStatsRequest.create({
          sessionId: 's1',
          sdk: 'stream-agents-react-native',
          sdkVersion: '0.1.0',
          webrtcVersion: '156.0.8',
          rtcStats: '[]',
          unifiedSessionId: 'u1',
        }),
      );
      assert.deepEqual(
        fake.rpcs.map((c) => c.method),
        [
          'SendAnswer',
          'IceTrickle',
          'IceRestart',
          'UpdateSubscriptions',
          'UpdateMuteStates',
          'SendStats',
        ],
      );
      assert.equal(fake.calls('SendAnswer')[0]?.request.negotiationId, 3);
      assert.deepEqual(fake.calls('UpdateMuteStates')[0]?.request.muteStates, [
        { trackType: TrackType.AUDIO, muted: true },
      ]);
      assert.equal(fake.calls('SendStats')[0]?.request.unifiedSessionId, 'u1');
    });

    it('returns Twirp errors and SFU application errors when told to', async () => {
      fake.handle('SetPublisher', (_call, calls) =>
        calls === 1
          ? {
              twirpError: {
                status: 503,
                code: 'unavailable',
                msg: 'try later',
              },
            }
          : {
              response: {
                error: {
                  code: ErrorCode.PUBLISH_TRACKS_MISMATCH,
                  message: 'mismatch',
                  shouldRetry: true,
                },
              },
            },
      );
      const client = signalClient(fake);
      const request = { sessionId: 's1', sdp: 'v=0', tracks: [] };
      await assert.rejects(
        async () => {
          await client.setPublisher(request);
        },
        (error: unknown) => {
          assert.ok(error instanceof RpcError);
          assert.equal(error.code, 'unavailable');
          assert.equal(error.message, 'try later');
          return true;
        },
      );
      const { response } = await client.setPublisher(request);
      assert.equal(response.error?.code, ErrorCode.PUBLISH_TRACKS_MISMATCH);
      assert.equal(response.error?.shouldRetry, true);

      fake.handle('SetPublisher', undefined);
      const restored = await client.setPublisher(request);
      assert.equal(restored.response.error, undefined);
    });

    it('can delay or drop a call', async () => {
      fake.handle('UpdateMuteStates', (_call, calls) =>
        calls === 1 ? { delayMs: 150 } : { drop: true },
      );
      const client = signalClient(fake);
      const started = Date.now();
      await client.updateMuteStates({ sessionId: 's1', muteStates: [] });
      assert.ok(Date.now() - started >= 140);
      await assert.rejects(async () => {
        await client.updateMuteStates({ sessionId: 's1', muteStates: [] });
      });
    });

    it('answers unknown methods with bad_route', async () => {
      const response = await fetch(
        `${fake.sfuUrl('sfu-1')}/stream.video.sfu.signal.SignalServer/Nope`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        },
      );
      assert.equal(response.status, 404);
      assert.equal(
        ((await response.json()) as { code: string }).code,
        'bad_route',
      );
    });
  });

  it('numbers everything it records in one order, across the coordinator, sockets and Twirp', async () => {
    await fetch(fake.hintUrl, { method: 'HEAD' });
    await fetch(`${fake.coordinatorUrl}/api/v2/video/call/agent/call-1/join`, {
      method: 'POST',
      body: '{}',
    });
    const client = await open(wsUrl(fake));
    client.send(joinRequest('s1'));
    await client.next('joinResponse');
    await signalClient(fake).setPublisher({
      sessionId: 's1',
      sdp: 'v=0',
      tracks: [],
    });
    client.ws.close(1000, 'bye');
    await fake.socket.closed;

    assert.deepEqual(
      fake.recorded.map((r) => r.kind),
      ['hint', 'join', 'open', 'request', 'rpc', 'close'],
    );
    assert.deepEqual(
      fake.recorded.map((r) => r.seq),
      [1, 2, 3, 4, 5, 6],
    );
  });
});
