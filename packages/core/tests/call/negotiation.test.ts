import assert from 'node:assert/strict';
import { describe } from 'node:test';

import {
  answerSdp,
  ErrorCode,
  PeerType,
  sfuEvents,
  subscriberOfferSdp,
  TrackType,
} from '../helpers/fake-sfu.js';
import {
  joinAndPublish,
  scenario,
  SVJS,
  useFakeClock,
  useRunningClock,
} from './harness.js';

/*
 * Negotiation: the publisher offers its one audio track through SetPublisher, the subscriber
 * answers the SFU's offers through SendAnswer.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

const ops = (pc: { operations: { op: string }[] }) =>
  pc.operations.map((o) => o.op);

describe('negotiation', () => {
  scenario(
    'publishes the microphone with one sendonly audio transceiver and SetPublisher, then applies the answer',
    [
      `${SVJS} Call.ts:2992-3042 (publish the microphone's track)`,
      `${SVJS} rtc/Publisher.ts:158-209 (addTransceiver sendonly, then negotiate)`,
      `${SVJS} rtc/Publisher.ts:606-674 (createOffer, setLocalDescription, SetPublisher, setRemoteDescription)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, platform } = world;
      await joinAndPublish(world);
      const [publisher] = platform.publishers;
      assert.ok(publisher);
      assert.equal(
        platform.operations.filter((o) => o.op === 'getMicrophone').length,
        1,
      );
      await fake.waitFor(
        () =>
          publisher.signalingState === 'stable' &&
          publisher.currentRemoteDescription,
        'the answer applied',
      );
      assert.deepEqual(
        ops(publisher).filter((op) => op !== 'getStats'),
        [
          'addTransceiver',
          'createOffer',
          'setLocalDescription',
          'setRemoteDescription',
        ],
      );
      const offer = publisher.operations.find(
        (o) => o.op === 'setLocalDescription',
      );
      const answer = publisher.operations.find(
        (o) => o.op === 'setRemoteDescription',
      );
      const setPublisher = fake.calls('SetPublisher')[0];
      assert.ok(
        offer?.op === 'setLocalDescription' &&
          answer?.op === 'setRemoteDescription' &&
          setPublisher,
      );
      assert.equal(
        setPublisher.request.sdp,
        offer.sdp,
        'SetPublisher carries the offer as set',
      );
      assert.equal(answer.type, 'answer');
      assert.equal(
        answer.sdp,
        answerSdp(setPublisher.request.sdp),
        'the SFU answer, as it came',
      );
      assert.equal(setPublisher.request.sessionId, fake.socket.sessionId);
    },
  );

  scenario(
    'announces the audio track with the SFU publish option and the call audio settings',
    [
      `${SVJS} rtc/Publisher.ts:721-753 (toTrackInfo: mid, stereo, dtx, red, muted, codec, publishOptionId)`,
      `${SVJS} rtc/Publisher.ts:120-122 (a clone of the track is published)`,
    ],
    async (world) => {
      await joinAndPublish(world);
      const { fake, platform } = world;
      const [publisher] = platform.publishers;
      const track = fake.calls('SetPublisher')[0]?.request.tracks;
      assert.ok(publisher && track);
      assert.equal(track.length, 1);
      const [info] = track;
      assert.ok(info);
      const sent = publisher.transceivers[0]?.sender.track;
      assert.equal(info.trackId, sent?.id);
      assert.notEqual(
        sent,
        platform.microphones[0]?.getAudioTracks()[0],
        'a clone, not the device track',
      );
      assert.equal(info.trackType, TrackType.AUDIO);
      assert.equal(info.mid, '0');
      assert.equal(info.muted, false);
      assert.equal(info.stereo, false, 'hifi_audio_enabled is off');
      assert.equal(info.dtx, true, 'opus_dtx_enabled');
      assert.equal(info.red, true, 'redundant_coding_enabled');
      assert.equal(info.publishOptionId, 1);
      assert.equal(info.codec?.name, 'opus');
      assert.deepEqual(info.layers, []);
    },
  );

  scenario(
    'never adds a video transceiver, though the SFU offers a video publish option',
    [
      `${SVJS} rtc/Publisher.ts:106-117 (publish options are per track type)`,
      'deviation: audio only, no video publish options are used',
    ],
    async (world) => {
      await joinAndPublish(world);
      for (const pc of world.platform.peerConnections) {
        for (const o of pc.operations) {
          if (o.op === 'addTransceiver') assert.equal(o.kind, 'audio');
        }
      }
      for (const call of world.fake.calls('SetPublisher')) {
        assert.ok(
          call.request.tracks.every((t) => t.trackType === TrackType.AUDIO),
        );
        assert.doesNotMatch(call.request.sdp, /^m=video /m);
      }
    },
  );

  scenario(
    'starts the audio session before opening the microphone',
    [
      'src/call/media-platform.ts MediaPlatform.audioSession (started before the microphone is opened)',
    ],
    async (world) => {
      await joinAndPublish(world);
      const order = world.platform.operations.map((o) => o.op);
      const started = order.indexOf('audioSession.start');
      assert.ok(started >= 0);
      assert.ok(started < order.indexOf('getMicrophone'));
    },
  );

  scenario(
    'gives both peer connections the coordinator ICE servers, bundled',
    [
      `${SVJS} rtc/helpers/rtcConfiguration.ts:3-14 (max-bundle; password becomes credential)`,
      `${SVJS} Call.ts:1770-1779 (one configuration for the publisher and the subscriber)`,
    ],
    async (world) => {
      await joinAndPublish(world);
      const { platform, fake } = world;
      fake.socket.send(
        sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1']), 1),
      );
      await fake.waitForRpc('SendAnswer');
      const [publisher] = platform.publishers;
      const [subscriber] = platform.subscribers;
      assert.ok(publisher && subscriber && publisher !== subscriber);
      for (const pc of [publisher, subscriber]) {
        assert.deepEqual(pc.configuration, {
          bundlePolicy: 'max-bundle',
          iceServers: [
            {
              urls: ['turn:turn.fake:3478'],
              username: 'turn-user',
              credential: 'turn-pass',
            },
          ],
        });
      }
    },
  );

  scenario(
    'answers a subscriber offer: remote offer, answer, local answer, then SendAnswer with its negotiationId',
    [
      `${SVJS} rtc/Subscriber.ts:40-61 (subscriberOffer handler)`,
      `${SVJS} rtc/Subscriber.ts:262-306 (setRemoteDescription, createAnswer, setLocalDescription, sendAnswer)`,
    ],
    async (world) => {
      const { fake, platform } = world;
      await joinAndPublish(world);
      fake.socket.send(
        sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1']), 42),
      );
      const sendAnswer = await fake.waitForRpc('SendAnswer');
      const [subscriber] = platform.subscribers;
      assert.ok(subscriber);
      assert.deepEqual(
        ops(subscriber).filter(
          (op) =>
            op === 'setRemoteDescription' ||
            op === 'createAnswer' ||
            op === 'setLocalDescription',
        ),
        ['setRemoteDescription', 'createAnswer', 'setLocalDescription'],
      );
      const local = subscriber.operations.find(
        (o) => o.op === 'setLocalDescription',
      );
      assert.ok(local?.op === 'setLocalDescription');
      assert.equal(sendAnswer.request.peerType, PeerType.SUBSCRIBER);
      assert.equal(sendAnswer.request.negotiationId, 42);
      assert.equal(sendAnswer.request.sdp, local.sdp);
      assert.equal(sendAnswer.request.sessionId, fake.socket.sessionId);
    },
  );

  scenario(
    'answers an offer the SFU sends right behind joinResponse',
    [
      `${SVJS} Call.ts:2065-2075 (the subscriber listens for offers before anything is awaited)`,
    ],
    async ({ fake, call }) => {
      fake.joinBehaviour = () => ({
        kind: 'accept',
        followUp: [
          sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1']), 1),
        ],
      });
      await call.join({ create: true });
      const answer = await fake.waitForRpc('SendAnswer');
      assert.equal(answer.request.negotiationId, 1);
    },
  );

  scenario(
    'keeps stereo in the answer for an offer with stereo=1',
    [
      `${SVJS} rtc/Subscriber.ts:274-276 (enableStereo on the answer)`,
      `${SVJS} rtc/helpers/sdp.ts:96-130 (stereo=1 added to opus fmtp of the offered mids)`,
    ],
    async (world) => {
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(
        sfuEvents.subscriberOffer(
          subscriberOfferSdp(['remote-1'], { stereo: true }),
          1,
        ),
      );
      const answer = await fake.waitForRpc('SendAnswer');
      assert.match(answer.request.sdp, /^a=fmtp:111 .*stereo=1/m);
    },
  );

  scenario(
    'gives SetPublisher at most 3 attempts',
    [
      `${SVJS} StreamSfuClient.ts:484-495 (setPublisher: retryable with 3 max attempts)`,
      `${SVJS} rpc/retryable.ts:35-66 (retry with retryInterval between attempts)`,
      `${SVJS} Call.ts:1817-1826, rtc/Publisher.ts:208 (the join waits for the publish: not awaited here, as the clock must move)`,
      `${SVJS} Call.ts:4065-4081 (applyDeviceConfig: 'Mic init failed' is logged, and the call stays joined)`,
    ],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      fake.handle('SetPublisher', () => ({
        twirpError: { status: 503, code: 'unavailable', msg: 'down' },
      }));
      const joining = call
        .join({ create: true })
        .catch((error: unknown) => error);
      await fake.waitForRpc('SetPublisher', 1);
      await clock.advance(10_000);
      await fake.waitForRpc('SetPublisher', 3);
      await clock.advance(10_000);
      assert.equal(fake.calls('SetPublisher').length, 3);
      assert.equal(
        await joining,
        undefined,
        'the microphone failed, and the call stays joined without it',
      );
      assert.equal(call.state.getLatestValue().callingState, 'joined');
      assert.equal(call.state.getLatestValue().isMuted, true);
    },
  );

  scenario(
    'retries SendAnswer until the SFU takes it',
    [
      `${SVJS} StreamSfuClient.ts:497-507 (sendAnswer: retryable, no attempt limit)`,
      `${SVJS} rpc/retryable.ts:41, 45-63`,
    ],
    async (world, t) => {
      const { fake } = world;
      const clock = useFakeClock(t);
      fake.handle('SendAnswer', (_c, calls) =>
        calls <= 3
          ? { twirpError: { status: 503, code: 'unavailable', msg: 'down' } }
          : undefined,
      );
      await world.call.join({ create: true });
      fake.socket.send(
        sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1']), 1),
      );
      await fake.waitForRpc('SendAnswer', 1);
      await clock.advance(20_000);
      await fake.waitForRpc('SendAnswer', 4);
      assert.ok(
        fake.calls('SendAnswer').every((c) => c.request.negotiationId === 1),
      );
    },
  );

  scenario(
    'repeats a call whose response error says shouldRetry',
    [`${SVJS} rpc/retryable.ts:63 (loop while response.error?.shouldRetry)`],
    async ({ fake, call }, t) => {
      const clock = useFakeClock(t);
      fake.handle('SetPublisher', (_c, calls) =>
        calls === 1
          ? {
              response: {
                error: {
                  code: ErrorCode.INTERNAL_SERVER_ERROR,
                  message: 'again',
                  shouldRetry: true,
                },
              },
            }
          : undefined,
      );
      await call.join({ create: true });
      await clock.advance(5000);
      await fake.waitForRpc('SetPublisher', 2);
    },
  );

  scenario(
    'rolls the offer back when SetPublisher answers with an error',
    [
      `${SVJS} rtc/Publisher.ts:653-654 (response.error throws a NegotiationError)`,
      `${SVJS} rtc/Publisher.ts:662-667 (rollback from have-local-offer)`,
      'joined muted and then unmuted: a failed publish at join fails the join, which closes the publisher (src/call/types.ts)',
    ],
    async ({ fake, platform, call, now }) => {
      fake.handle('SetPublisher', () => ({
        response: {
          error: {
            code: ErrorCode.PUBLISH_TRACKS_MISMATCH,
            message: 'mismatch',
            shouldRetry: false,
          },
        },
      }));
      await call.join({ create: true, muted: true });
      await assert.rejects(call.setMuted(false));
      await fake.waitForRpc('SetPublisher');
      const [publisher] = platform.publishers;
      assert.ok(publisher);
      await fake.waitFor(
        () =>
          publisher.operations.some(
            (o) => o.op === 'setLocalDescription' && o.type === 'rollback',
          ),
        'a rollback',
      );
      assert.equal(publisher.signalingState, 'stable');
      assert.ok(
        !publisher.operations.some((o) => o.op === 'setRemoteDescription'),
      );
      assert.equal(now().callingState, 'joined', 'the call stays up');
    },
  );

  scenario(
    'restarts the publisher’s ICE when the SFU asks: an iceRestart offer through SetPublisher',
    [
      `${SVJS} rtc/Publisher.ts:60-63 (iceRestart event for the publisher)`,
      `${SVJS} rtc/Publisher.ts:591-599 (negotiate with iceRestart: true)`,
    ],
    async (world) => {
      const { fake, platform } = world;
      await joinAndPublish(world);
      const [publisher] = platform.publishers;
      assert.ok(publisher);
      const firstUfrag = publisher.localUfrag;
      fake.socket.send(sfuEvents.iceRestart(PeerType.PUBLISHER_UNSPECIFIED));
      const second = await fake.waitForRpc('SetPublisher', 2);
      assert.ok(
        publisher.operations.some(
          (o) => o.op === 'createOffer' && o.iceRestart,
        ),
      );
      assert.notEqual(publisher.localUfrag, firstUfrag);
      assert.match(
        second.request.sdp,
        new RegExp(`a=ice-ufrag:${publisher.localUfrag}`),
      );
    },
  );

  scenario(
    'ignores an iceRestart event for the subscriber on the publisher',
    [`${SVJS} rtc/Publisher.ts:60-63 (only PUBLISHER_UNSPECIFIED)`],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.iceRestart(PeerType.SUBSCRIBER));
      fake.socket.send(sfuEvents.dominantSpeakerChanged('nobody', 'nobody')); // a marker
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(fake.calls('SetPublisher').length, 1);
    },
  );

  scenario(
    'asks the SFU for an IceRestart when the connected subscriber fails',
    [
      `${SVJS} rtc/BasePeerConnection.ts:507-512 (failed: restart ICE at once)`,
      `${SVJS} rtc/Subscriber.ts:101-123 (IceRestart RPC for the SUBSCRIBER)`,
    ],
    async (world) => {
      const { fake, platform } = world;
      await joinAndPublish(world);
      fake.socket.send(
        sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1']), 1),
      );
      await fake.waitForRpc('SendAnswer');
      const [subscriber] = platform.subscribers;
      assert.ok(subscriber);
      subscriber.setConnectionState('connected');
      subscriber.setConnectionState('failed');
      const restart = await fake.waitForRpc('IceRestart');
      assert.equal(restart.request.peerType, PeerType.SUBSCRIBER);
      assert.equal(restart.request.sessionId, fake.socket.sessionId);
    },
  );

  scenario(
    'never subscribes to video',
    [
      `${SVJS} StreamSfuClient.ts:470-482 (UpdateSubscriptions)`,
      'deviation: audio only, no video or screen-share subscriptions',
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      await joinAndPublish(world);
      await new Promise((r) => setTimeout(r, 300));
      for (const call of fake.calls('UpdateSubscriptions')) {
        assert.ok(
          call.request.tracks.every(
            (track) =>
              track.trackType !== TrackType.VIDEO &&
              track.trackType !== TrackType.SCREEN_SHARE,
          ),
        );
      }
    },
  );

  scenario(
    'sends every SFU RPC as JSON',
    [
      `${SVJS} rpc/createClient.ts:18-25 (TwirpFetchTransport with sendJson: true)`,
      'decision: JSON, as in stream-video-js (README, decision 4)',
    ],
    async (world) => {
      const { fake, call } = world;
      await joinAndPublish(world);
      await call.setMuted(true);
      await fake.waitForRpc('UpdateMuteStates');
      await call.leave();
      assert.ok(fake.rpcs.length >= 2);
      assert.deepEqual(
        [...new Set(fake.rpcs.map((rpc) => rpc.contentType))],
        ['application/json'],
      );
    },
  );
});
