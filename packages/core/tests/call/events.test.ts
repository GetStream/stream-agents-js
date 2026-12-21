import assert from 'node:assert/strict';
import { describe } from 'node:test';

import {
  participant,
  sfuEvents,
  subscriberOfferSdp,
} from '../helpers/fake-sfu.js';
import {
  useRunningClock,
  CID,
  joinAndPublish,
  scenario,
  SVJS,
  type World,
} from './harness.js';

/*
 * What the SFU says about the people on the call, and how it lands in VoiceCallState.
 * Paths below are under stream-video-js@87866c1d9 packages/client/src/.
 */

const bob = participant({
  userId: 'bob',
  sessionId: 'bob-session',
  name: 'Bob',
});
const carol = participant({
  userId: 'carol',
  sessionId: 'carol-session',
  name: 'Carol',
});

const remote = (world: World, sessionId: string) =>
  world.now().participants.find((p) => p.sessionId === sessionId);

describe('SFU events', () => {
  scenario(
    'adds a participant on participantJoined, once, and removes them on participantLeft',
    [
      `${SVJS} events/participant.ts:26-57 (updateOrAddParticipant: duplicates are merged)`,
      `${SVJS} events/participant.ts:62-73 (participantLeft removes by session id)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.participantJoined(CID, bob));
      fake.socket.send(sfuEvents.participantJoined(CID, bob));
      await fake.waitFor(
        () => remote(world, bob.sessionId),
        'Bob in the call state',
      );
      assert.equal(
        world.now().participants.filter((p) => p.sessionId === bob.sessionId)
          .length,
        1,
      );
      assert.deepEqual(
        {
          userId: remote(world, bob.sessionId)?.userId,
          name: remote(world, bob.sessionId)?.name,
          isLocal: remote(world, bob.sessionId)?.isLocal,
        },
        { userId: 'bob', name: 'Bob', isLocal: false },
      );

      fake.socket.send(sfuEvents.participantLeft(CID, bob));
      await fake.waitFor(() => !remote(world, bob.sessionId), 'Bob gone');
    },
  );

  scenario(
    'lists the participants the join response names',
    [
      `${SVJS} Call.ts:1735-1738 (state.updateFromSfuCallState)`,
      `${SVJS} store/CallState.ts:1255-1290`,
    ],
    async (world) => {
      const { fake } = world;
      fake.remoteParticipants = [bob, carol];
      await joinAndPublish(world);
      assert.deepEqual(
        world
          .now()
          .participants.map((p) => p.userId)
          .sort(),
        ['alice', 'bob', 'carol'],
      );
      assert.equal(world.now().localParticipant?.userId, 'alice');
    },
  );

  scenario(
    'updates audio levels and who is speaking on audioLevelChanged',
    [
      `${SVJS} events/speaker.ts:38-56 (audioLevel and isSpeaking patched by session id)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      fake.remoteParticipants = [bob, carol];
      await joinAndPublish(world);
      fake.socket.send(
        sfuEvents.audioLevelChanged([
          {
            userId: 'bob',
            sessionId: bob.sessionId,
            level: 0.75,
            isSpeaking: true,
          },
          {
            userId: 'carol',
            sessionId: carol.sessionId,
            level: 0.0625,
            isSpeaking: false,
          },
        ]),
      );
      await fake.waitFor(
        () => remote(world, bob.sessionId)?.isSpeaking,
        'Bob speaking',
      );
      // levels are protobuf floats: 0.75 and 0.0625 survive float32 as they are
      assert.equal(remote(world, bob.sessionId)?.audioLevel, 0.75);
      assert.equal(remote(world, carol.sessionId)?.isSpeaking, false);
      assert.equal(remote(world, carol.sessionId)?.audioLevel, 0.0625);
    },
  );

  scenario(
    'marks one dominant speaker at a time on dominantSpeakerChanged',
    [
      `${SVJS} events/speaker.ts:5-33 (the new one marked, the old one unmarked)`,
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      fake.remoteParticipants = [bob, carol];
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.dominantSpeakerChanged('bob', bob.sessionId));
      await fake.waitFor(
        () => remote(world, bob.sessionId)?.isDominantSpeaker,
        'Bob dominant',
      );
      fake.socket.send(
        sfuEvents.dominantSpeakerChanged('carol', carol.sessionId),
      );
      await fake.waitFor(
        () => remote(world, carol.sessionId)?.isDominantSpeaker,
        'Carol dominant',
      );
      assert.equal(remote(world, bob.sessionId)?.isDominantSpeaker, false);
    },
  );

  scenario(
    'ignores changePublishQuality for audio: no new negotiation',
    [
      `${SVJS} rtc/Publisher.ts:65-78 (only videoSenders are acted on)`,
      'deviation D12: audio only',
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake } = world;
      await joinAndPublish(world);
      fake.socket.send(sfuEvents.changePublishQuality());
      await new Promise((r) => setTimeout(r, 300));
      assert.equal(fake.calls('SetPublisher').length, 1);
      assert.equal(world.now().callingState, 'joined');
    },
  );

  scenario(
    'plays a remote participant’s audio once its track arrives, and stops when they leave',
    [
      `${SVJS} rtc/Subscriber.ts:125-170 (handleOnTrack: the stream goes to the participant by track lookup prefix)`,
      'src/call/media-platform.ts (attachRemoteAudio; its returned function detaches)',
    ],
    async (world, t) => {
      useRunningClock(t);
      const { fake, platform } = world;
      fake.remoteParticipants = [bob];
      await joinAndPublish(world);
      fake.socket.send(
        sfuEvents.subscriberOffer(
          subscriberOfferSdp([`${bob.trackLookupPrefix}:audio`]),
          1,
        ),
      );
      await fake.waitForRpc('SendAnswer');
      const [subscriber] = platform.subscribers;
      assert.ok(subscriber);
      subscriber.emitRemoteTrack(`${bob.trackLookupPrefix}:TRACK_TYPE_AUDIO:0`);
      await fake.waitFor(
        () => remote(world, bob.sessionId)?.audioStream,
        'Bob’s stream on his participant',
      );
      assert.ok(
        platform.operations.some(
          (o) => o.op === 'attachRemoteAudio' && o.sessionId === bob.sessionId,
        ),
      );

      fake.socket.send(sfuEvents.participantLeft(CID, bob));
      await fake.waitFor(
        () =>
          platform.operations.some(
            (o) =>
              o.op === 'detachRemoteAudio' && o.sessionId === bob.sessionId,
          ),
        'Bob’s audio detached',
      );
    },
  );
});
