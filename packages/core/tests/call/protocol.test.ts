import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IMessageType, JsonValue } from '@protobuf-ts/runtime';
import { SfuEvents, SfuModels } from '@stream-io/video-client';

import {
  SfuEvent,
  SfuRequest,
} from '../../src/generated/sfu/video/sfu/event/events.js';
import {
  ClientCapability,
  ICETrickle,
  ParticipantSource,
  PeerType,
  PublishOption,
  SdkType,
  TrackType,
  WebsocketReconnectStrategy,
} from '../../src/generated/sfu/video/sfu/models/models.js';
import {
  ICERestartRequest,
  SendAnswerRequest,
  SendStatsRequest,
  SetPublisherRequest,
  SetPublisherResponse,
  UpdateMuteStatesRequest,
  UpdateSubscriptionsRequest,
} from '../../src/generated/sfu/video/sfu/signal_rpc/signal.js';
import {
  DEFAULT_PUBLISH_OPTIONS,
  ErrorCode,
  participant,
  sfuEvents,
  subscriberOfferSdp,
  type EventPayload,
} from '../helpers/fake-sfu.js';

/*
 * The SFU protocol in src/generated/sfu (copied from stream-video-js@87866c1d9) against the
 * one compiled into @stream-io/video-client, the devDependency: what one encodes, the other
 * decodes to the same message, and both encode it to the same bytes. The fake speaks ours,
 * the SFU speaks what video-client speaks, so this is what makes the fake's frames real ones.
 *
 * video-client exports the socket messages (SfuEvents) and the models (SfuModels), not the
 * Twirp request messages; those are checked for a lossless round trip through both of
 * Twirp's encodings, which is what the fake decodes.
 */

const joinRequest = SfuRequest.create({
  requestPayload: {
    oneofKind: 'joinRequest',
    joinRequest: {
      token: 'sfu-token-1',
      sessionId: 'session-1',
      unifiedSessionId: 'session-1',
      subscriberSdp: subscriberOfferSdp(['t1']).replace(
        'a=sendonly',
        'a=recvonly',
      ),
      publisherSdp: subscriberOfferSdp(['t1']),
      clientDetails: {
        sdk: { type: SdkType.REACT_NATIVE, major: '0', minor: '1', patch: '0' },
        os: { name: 'ios', version: '18.2', architecture: 'arm64' },
        device: { name: 'iPhone', version: 'iPhone16,1' },
        webrtcVersion: '156.0.8',
      },
      fastReconnect: false,
      reconnectDetails: {
        strategy: WebsocketReconnectStrategy.REJOIN,
        announcedTracks: [
          {
            trackId: 'track-1',
            trackType: TrackType.AUDIO,
            layers: [],
            mid: '0',
            stereo: false,
            dtx: true,
            red: true,
            muted: false,
            publishOptionId: 1,
            selfSubAudioVideo: false,
            codec: {
              name: 'opus',
              payloadType: 111,
              clockRate: 48000,
              encodingParameters: '2',
              fmtp: 'minptime=10;useinbandfec=1',
            },
          },
        ],
        subscriptions: [],
        reconnectAttempt: 2,
        fromSfuId: 'sfu-1',
        previousSessionId: 'session-0',
        reason: 'sfu_error',
      },
      preferredPublishOptions: [],
      preferredSubscribeOptions: [],
      capabilities: [ClientCapability.SUBSCRIBER_VIDEO_PAUSE],
      source: ParticipantSource.WEBRTC_UNSPECIFIED,
    },
  },
});

const requests: Record<string, SfuRequest> = {
  joinRequest,
  healthCheckRequest: SfuRequest.create({
    requestPayload: { oneofKind: 'healthCheckRequest', healthCheckRequest: {} },
  }),
  leaveCallRequest: SfuRequest.create({
    requestPayload: {
      oneofKind: 'leaveCallRequest',
      leaveCallRequest: {
        sessionId: 'session-1',
        reason: 'user is leaving the call',
      },
    },
  }),
};

const agent = participant({
  userId: 'agent',
  sessionId: 'agent-1',
  publishedTracks: [TrackType.AUDIO],
});

const events: Record<string, EventPayload> = {
  joinResponse: {
    oneofKind: 'joinResponse',
    joinResponse: {
      callState: {
        participants: [agent],
        participantCount: { total: 2, anonymous: 0 },
        pins: [],
        e2EeEnabled: false,
      },
      reconnected: false,
      fastReconnectDeadlineSeconds: 30,
      publishOptions: DEFAULT_PUBLISH_OPTIONS.map((o) =>
        PublishOption.create(o),
      ),
    },
  },
  healthCheckResponse: {
    oneofKind: 'healthCheckResponse',
    healthCheckResponse: { participantCount: { total: 2, anonymous: 0 } },
  },
  participantJoined: sfuEvents.participantJoined('agent:call-1', agent),
  participantLeft: sfuEvents.participantLeft('agent:call-1', agent),
  subscriberOffer: sfuEvents.subscriberOffer(
    subscriberOfferSdp(['t1'], { stereo: true }),
    4,
  ),
  iceTrickle: sfuEvents.iceTrickle(PeerType.SUBSCRIBER, {
    candidate:
      'candidate:1 1 udp 2122260223 10.0.0.1 50000 typ host ufrag sfusub1',
    sdpMid: '0',
    sdpMLineIndex: 0,
  }),
  iceRestart: sfuEvents.iceRestart(PeerType.PUBLISHER_UNSPECIFIED),
  error: sfuEvents.error(
    ErrorCode.SFU_SHUTTING_DOWN,
    'draining',
    WebsocketReconnectStrategy.MIGRATE,
    true,
  ),
  goAway: sfuEvents.goAway(),
  callEnded: sfuEvents.callEnded(),
  changePublishQuality: sfuEvents.changePublishQuality(),
  audioLevelChanged: sfuEvents.audioLevelChanged([
    { userId: 'agent', sessionId: 'agent-1', level: 0.5, isSpeaking: true },
  ]),
  dominantSpeakerChanged: sfuEvents.dominantSpeakerChanged('agent', 'agent-1'),
  participantMigrationComplete: sfuEvents.participantMigrationComplete(),
};

/** Asserts `ours` and `theirs` agree on `message`, both ways, to the byte. */
const assertSameWire = <T extends object>(
  ours: IMessageType<T>,
  theirs: {
    fromBinary(b: Uint8Array): object;
    toBinary(m: never): Uint8Array;
    toJson(m: never): JsonValue;
    fromJson(j: JsonValue): object;
  },
  message: T,
) => {
  const bytes = ours.toBinary(message);
  const decoded = theirs.fromBinary(bytes);
  assert.deepEqual(
    theirs.toJson(decoded as never),
    ours.toJson(message),
    'theirs decodes ours',
  );
  assert.deepEqual(
    Buffer.from(theirs.toBinary(decoded as never)),
    Buffer.from(bytes),
    'theirs re-encodes the same bytes',
  );

  const back = ours.fromBinary(
    theirs.toBinary(theirs.fromJson(ours.toJson(message)) as never),
  );
  assert.deepEqual(back, ours.fromBinary(bytes), 'ours decodes theirs');
};

describe('SFU protocol vs @stream-io/video-client', () => {
  for (const [kind, request] of Object.entries(requests)) {
    it(`SfuRequest ${kind} has the same wire form`, () => {
      assertSameWire(SfuRequest, SfuEvents.SfuRequest, request);
    });
  }

  for (const [kind, payload] of Object.entries(events)) {
    it(`SfuEvent ${kind} has the same wire form`, () => {
      assertSameWire(
        SfuEvent,
        SfuEvents.SfuEvent,
        SfuEvent.create({ eventPayload: payload }),
      );
    });
  }

  it('ICETrickle (a model and a Twirp body) has the same wire form', () => {
    assertSameWire(ICETrickle, SfuModels.ICETrickle, {
      peerType: PeerType.SUBSCRIBER,
      iceCandidate: '{"candidate":"candidate:1"}',
      sessionId: 'session-1',
    });
  });

  it('keeps the enum values the scenarios rely on', () => {
    assert.equal(
      SfuModels.WebsocketReconnectStrategy.FAST,
      WebsocketReconnectStrategy.FAST,
    );
    assert.equal(
      SfuModels.WebsocketReconnectStrategy.REJOIN,
      WebsocketReconnectStrategy.REJOIN,
    );
    assert.equal(
      SfuModels.WebsocketReconnectStrategy.MIGRATE,
      WebsocketReconnectStrategy.MIGRATE,
    );
    assert.equal(
      SfuModels.WebsocketReconnectStrategy.DISCONNECT,
      WebsocketReconnectStrategy.DISCONNECT,
    );
    assert.equal(SfuModels.ErrorCode.SFU_FULL, ErrorCode.SFU_FULL);
    assert.equal(
      SfuModels.ErrorCode.PARTICIPANT_NOT_FOUND,
      ErrorCode.PARTICIPANT_NOT_FOUND,
    );
    assert.equal(SfuModels.TrackType.AUDIO, TrackType.AUDIO);
    assert.equal(SfuModels.PeerType.SUBSCRIBER, PeerType.SUBSCRIBER);
  });
});

describe('Twirp request messages round-trip through both encodings', () => {
  const cases: [string, IMessageType<any>, object][] = [
    [
      'SetPublisherRequest',
      SetPublisherRequest,
      {
        sdp: subscriberOfferSdp(['t1']),
        sessionId: 'session-1',
        tracks: (
          joinRequest.requestPayload as {
            joinRequest: { reconnectDetails: { announcedTracks: object[] } };
          }
        ).joinRequest.reconnectDetails.announcedTracks,
      },
    ],
    [
      'SetPublisherResponse',
      SetPublisherResponse,
      {
        sdp: 'v=0',
        sessionId: 'session-1',
        iceRestart: false,
        error: {
          code: ErrorCode.PUBLISH_TRACKS_MISMATCH,
          message: 'x',
          shouldRetry: true,
        },
      },
    ],
    [
      'SendAnswerRequest',
      SendAnswerRequest,
      {
        peerType: PeerType.SUBSCRIBER,
        sdp: 'v=0',
        sessionId: 'session-1',
        negotiationId: 9,
      },
    ],
    [
      'ICERestartRequest',
      ICERestartRequest,
      { sessionId: 'session-1', peerType: PeerType.SUBSCRIBER },
    ],
    [
      'UpdateMuteStatesRequest',
      UpdateMuteStatesRequest,
      {
        sessionId: 'session-1',
        muteStates: [{ trackType: TrackType.AUDIO, muted: true }],
      },
    ],
    [
      'UpdateSubscriptionsRequest',
      UpdateSubscriptionsRequest,
      {
        sessionId: 'session-1',
        tracks: [
          { userId: 'agent', sessionId: 'agent-1', trackType: TrackType.AUDIO },
        ],
      },
    ],
    [
      'SendStatsRequest',
      SendStatsRequest,
      {
        sessionId: 'session-1',
        subscriberStats: '',
        publisherStats: '',
        webrtcVersion: '156.0.8',
        sdk: 'stream-agents-react-native',
        sdkVersion: '0.1.0',
        rtcStats: '[]',
        unifiedSessionId: 'session-1',
        telemetry: {
          data: {
            oneofKind: 'connectionTimeSeconds',
            connectionTimeSeconds: 1.5,
          },
        },
      },
    ],
  ];

  for (const [name, type, partial] of cases) {
    it(name, () => {
      const message = type.create(partial);
      assert.deepEqual(
        type.fromBinary(type.toBinary(message)),
        message,
        'protobuf',
      );
      assert.deepEqual(
        type.fromJsonString(type.toJsonString(message)),
        message,
        'JSON',
      );
    });
  }
});
