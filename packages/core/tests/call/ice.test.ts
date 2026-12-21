import assert from 'node:assert/strict';
import { describe } from 'node:test';

import {
  PeerType,
  sfuEvents,
  subscriberOfferSdp,
} from '../helpers/fake-sfu.js';
import {
  joinAndPublish,
  scenario,
  SVJS,
  useRunningClock,
  type World,
} from './harness.js';
import type { FakePeerConnection } from './platform.js';

/*
 * ICE trickle, both ways: local candidates go up through IceTrickle, the SFU's come down as
 * iceTrickle events and wait in a buffer until their peer connection can take them.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

const remoteCandidate = (ufrag: string, port = 40000): RTCIceCandidateInit => ({
  candidate: `candidate:7 1 udp 2122260223 10.0.0.9 ${port} typ host generation 0 ufrag ${ufrag} network-id 1`,
  sdpMid: '0',
  sdpMLineIndex: 0,
  usernameFragment: ufrag,
});

/** Joins, answers one subscriber offer, and returns the subscriber. */
const withSubscriber = async (
  world: World,
  ufrag = 'sfusub1',
): Promise<FakePeerConnection> => {
  await joinAndPublish(world);
  world.fake.socket.send(
    sfuEvents.subscriberOffer(subscriberOfferSdp(['remote-1'], { ufrag }), 1),
  );
  await world.fake.waitForRpc('SendAnswer');
  const [subscriber] = world.platform.subscribers;
  assert.ok(subscriber);
  return subscriber;
};

describe('ICE trickle', () => {
  scenario(
    'trickles each local candidate through IceTrickle, as JSON, with its peer type',
    [
      `${SVJS} rtc/BasePeerConnection.ts:349-368 (onIceCandidate → sfuClient.iceTrickle)`,
      `${SVJS} rtc/helpers/iceCandiates.ts:4-11 (toJSON)`,
      `${SVJS} StreamSfuClient.ts:509-519 (the session id is added)`,
    ],
    async (world) => {
      const { fake } = world;
      const subscriber = await withSubscriber(world);
      const [publisher] = world.platform.publishers;
      assert.ok(publisher);

      const published = publisher.emitLocalCandidate();
      const subscribed = subscriber.emitLocalCandidate();
      await fake.waitForRpc('IceTrickle', 2);
      const trickled = fake.calls('IceTrickle').map((c) => c.request);
      const byPeer = new Map(trickled.map((r) => [r.peerType, r]));
      assert.deepEqual(
        JSON.parse(
          byPeer.get(PeerType.PUBLISHER_UNSPECIFIED)?.iceCandidate ?? '{}',
        ),
        published,
      );
      assert.deepEqual(
        JSON.parse(byPeer.get(PeerType.SUBSCRIBER)?.iceCandidate ?? '{}'),
        subscribed,
      );
      assert.ok(trickled.every((r) => r.sessionId === fake.socket.sessionId));
    },
  );

  scenario(
    'does not trickle the end-of-candidates null',
    [
      `${SVJS} rtc/BasePeerConnection.ts:350-354 (null candidate: nothing sent)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      await joinAndPublish(world);
      const [publisher] = world.platform.publishers;
      assert.ok(publisher);
      publisher.endOfCandidates();
      publisher.emitLocalCandidate();
      await world.fake.waitForRpc('IceTrickle');
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(world.fake.calls('IceTrickle').length, 1);
    },
  );

  scenario(
    'holds the SFU’s candidates until the remote description is set, then adds them',
    [
      `${SVJS} StreamSfuClient.ts:286-294 (iceTrickle events go to the buffer)`,
      `${SVJS} rtc/Subscriber.ts:267-272 (added right after setRemoteDescription)`,
      `${SVJS} rtc/BasePeerConnection.ts:249-272 (addTrickledIceCandidates)`,
      `${SVJS} rtc/__tests__/IceTrickleBuffer.test.ts:30 (buffered candidates replayed)`,
    ],
    async (world) => {
      const { fake, platform } = world;
      await joinAndPublish(world);
      const early = remoteCandidate('sfusub1');
      fake.socket.send(sfuEvents.iceTrickle(PeerType.SUBSCRIBER, early));
      fake.socket.send(
        sfuEvents.subscriberOffer(
          subscriberOfferSdp(['remote-1'], { ufrag: 'sfusub1' }),
          1,
        ),
      );
      await fake.waitForRpc('SendAnswer');
      const [subscriber] = platform.subscribers;
      assert.ok(subscriber);
      await fake.waitFor(
        () => subscriber.addedCandidates.length === 1,
        'the early candidate added',
      );
      assert.deepEqual(subscriber.addedCandidates[0], early);
      const order = subscriber.operations.map((o) => o.op);
      assert.ok(
        order.indexOf('setRemoteDescription') <
          order.indexOf('addIceCandidate'),
      );
    },
  );

  scenario(
    'adds the SFU’s live candidates to the peer connection they are for',
    [
      `${SVJS} rtc/IceTrickleBuffer.ts:24-39 (by peer type)`,
      `${SVJS} rtc/__tests__/IceTrickleBuffer.test.ts:42, 103 (live candidates; independent generations)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      const subscriber = await withSubscriber(world);
      const [publisher] = world.platform.publishers;
      assert.ok(publisher);
      const forSubscriber = remoteCandidate('sfusub1', 40001);
      const forPublisher = remoteCandidate('sfuufrag', 40002);
      fake.socket.send(
        sfuEvents.iceTrickle(PeerType.SUBSCRIBER, forSubscriber),
      );
      fake.socket.send(
        sfuEvents.iceTrickle(PeerType.PUBLISHER_UNSPECIFIED, forPublisher),
      );
      await fake.waitFor(
        () =>
          subscriber.addedCandidates.length === 1 &&
          publisher.addedCandidates.length === 1,
        'one candidate each',
      );
      assert.deepEqual(subscriber.addedCandidates, [forSubscriber]);
      assert.deepEqual(publisher.addedCandidates, [forPublisher]);
    },
  );

  scenario(
    'drops candidates of a superseded ICE generation after the SFU restarts ICE',
    [
      `${SVJS} rtc/IceTrickleBuffer.ts:93-124 (generations by ufrag; superseded ones evicted)`,
      `${SVJS} rtc/__tests__/IceTrickleBuffer.test.ts:53, 67 (superseded dropped, future held)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      const subscriber = await withSubscriber(world, 'sfusub1');
      const future = remoteCandidate('sfusub2', 40010);
      fake.socket.send(sfuEvents.iceTrickle(PeerType.SUBSCRIBER, future));
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(
        subscriber.addedCandidates.length,
        0,
        'a future generation is held',
      );

      fake.socket.send(
        sfuEvents.subscriberOffer(
          subscriberOfferSdp(['remote-1'], { ufrag: 'sfusub2' }),
          2,
          true,
        ),
      );
      await fake.waitForRpc('SendAnswer', 2);
      await fake.waitFor(
        () => subscriber.addedCandidates.length === 1,
        'the held candidate added',
      );
      assert.deepEqual(subscriber.addedCandidates, [future]);

      fake.socket.send(
        sfuEvents.iceTrickle(
          PeerType.SUBSCRIBER,
          remoteCandidate('sfusub1', 40011),
        ),
      );
      const current = remoteCandidate('sfusub2', 40012);
      fake.socket.send(sfuEvents.iceTrickle(PeerType.SUBSCRIBER, current));
      await fake.waitFor(
        () => subscriber.addedCandidates.length === 2,
        'the current candidate added',
      );
      await new Promise((r) => setTimeout(r, 100));
      assert.deepEqual(subscriber.addedCandidates, [future, current]);
    },
  );
});
