import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyCallGrants,
  CallingState,
  CallState,
} from '../../src/call/call-state.js';
import {
  getStreamClientId,
  toSfuDeviceState,
} from '../../src/call/client-details.js';
import { Dispatcher } from '../../src/call/dispatcher.js';
import { IceTrickleBuffer } from '../../src/call/ice-trickle-buffer.js';
import { withoutConcurrency } from '../../src/call/internal/concurrency.js';
import {
  retryInterval,
  SlidingWindowRateLimiter,
} from '../../src/call/internal/utils.js';
import { MuteStateSync } from '../../src/call/mute-state-sync.js';
import { computeAudioLayers } from '../../src/call/rtc/layers.js';
import { enableStereo, removeCodecsExcept } from '../../src/call/rtc/sdp.js';
import type { StreamSfuClient } from '../../src/call/sfu-client.js';
import {
  AudioBitrateProfile,
  PeerType,
  PublishOption,
  SdkType,
  TrackType,
} from '../../src/generated/sfu/video/sfu/models/models.js';
import { AUDIO_OFFER_SDP } from './fakes.js';

describe('call client: SDP', () => {
  it('copies the offered stereo into the answer', () => {
    const offer = AUDIO_OFFER_SDP.replace(
      'minptime=10;useinbandfec=1',
      'minptime=10;stereo=1',
    );
    const answer = enableStereo(offer, AUDIO_OFFER_SDP);
    assert.match(answer, /a=fmtp:111 minptime=10;useinbandfec=1;stereo=1/);
  });

  it('leaves the answer alone when no stereo is offered', () => {
    assert.equal(
      enableStereo(AUDIO_OFFER_SDP, AUDIO_OFFER_SDP),
      AUDIO_OFFER_SDP,
    );
  });

  it('keeps only the given codec', () => {
    const sdp = removeCodecsExcept(AUDIO_OFFER_SDP, 'audio/opus', undefined);
    assert.match(sdp, /m=audio 9 UDP\/TLS\/RTP\/SAVPF 111\r\n/);
    assert.doesNotMatch(sdp, /red\/48000/);
  });
});

describe('call client: audio layers', () => {
  const option = PublishOption.create({ trackType: TrackType.AUDIO, id: 1 });

  it('uses 64 kbps for voice and 128 kbps for high quality by default', () => {
    assert.deepEqual(computeAudioLayers(option, {}), [{ maxBitrate: 64_000 }]);
    assert.deepEqual(
      computeAudioLayers(option, {
        audioBitrateProfile: AudioBitrateProfile.MUSIC_HIGH_QUALITY,
      }),
      [{ maxBitrate: 128_000 }],
    );
  });

  it("takes the SFU's bitrate for the profile when it sends one", () => {
    const withProfiles = PublishOption.create({
      trackType: TrackType.AUDIO,
      audioBitrateProfiles: [
        {
          profile: AudioBitrateProfile.VOICE_STANDARD_UNSPECIFIED,
          bitrate: 32_000,
        },
      ],
    });
    const voice = {
      audioBitrateProfile: AudioBitrateProfile.VOICE_STANDARD_UNSPECIFIED,
    };
    assert.deepEqual(computeAudioLayers(withProfiles, voice), [
      { maxBitrate: 32_000 },
    ]);
  });
});

describe('call client: client details', () => {
  it('maps the device state by OS', () => {
    assert.deepEqual(
      toSfuDeviceState('ios', {
        thermalState: 'SERIOUS',
        isLowPowerMode: true,
      }),
      {
        oneofKind: 'apple',
        apple: { thermalState: 3, isLowPowerModeEnabled: true },
      },
    );
    assert.equal(
      toSfuDeviceState('android', {
        thermalState: undefined,
        isLowPowerMode: false,
      }).oneofKind,
      'android',
    );
    assert.deepEqual(toSfuDeviceState('ios', undefined), {
      oneofKind: undefined,
    });
  });

  it('names the call client and its release in X-Stream-Client, whichever SDK calls', () => {
    const id = getStreamClientId({
      type: SdkType.REACT_NATIVE,
      major: '0',
      minor: '1',
      patch: '2',
    });
    assert.equal(id, 'stream-agents-video-v0.1.2');
  });
});

describe('call client: utils', () => {
  it('backs off with jitter, capped at 5 s', () => {
    for (let i = 0; i < 20; i++) {
      const value = retryInterval(i);
      assert.ok(value >= 0 && value <= 5000, `${value}`);
    }
  });

  it('limits registrations inside a rolling window', () => {
    const limiter = new SlidingWindowRateLimiter(2, 1000);
    assert.ok(limiter.tryRegister(0));
    assert.ok(limiter.tryRegister(10));
    assert.ok(!limiter.tryRegister(20));
    assert.ok(limiter.tryRegister(1011));
  });

  it('runs tasks of one tag one after another', async () => {
    const order: string[] = [];
    const tag = Symbol('t');
    const a = withoutConcurrency(tag, async () => {
      await new Promise((r) => setTimeout(r, 10));
      order.push('a');
    });
    const b = withoutConcurrency(tag, async () => {
      order.push('b');
    });
    await Promise.all([a, b]);
    assert.deepEqual(order, ['a', 'b']);
  });
});

describe('call client: dispatcher', () => {
  it('routes by tag, and `*` listeners get every tag', () => {
    const dispatcher = new Dispatcher();
    const got: string[] = [];
    dispatcher.on('goAway', '1', () => got.push('1'));
    dispatcher.on('goAway', '*', () => got.push('*'));
    dispatcher.on(
      'goAway',
      () => '2',
      () => got.push('dynamic 2'),
    );
    dispatcher.dispatch(
      { eventPayload: { oneofKind: 'goAway', goAway: { reason: 0 } } },
      '2',
    );
    assert.deepEqual(got, ['*', 'dynamic 2']);
  });
});

describe('call client: ICE trickle buffer', () => {
  const candidate = (ufrag: string) =>
    JSON.stringify({
      candidate: `candidate:1 1 udp 1 1.2.3.4 5 typ host ufrag ${ufrag}`,
      usernameFragment: ufrag,
    });

  it('replays only the active generation', () => {
    const buffer = new IceTrickleBuffer();
    buffer.push({
      peerType: PeerType.SUBSCRIBER,
      iceCandidate: candidate('old'),
      sessionId: 's',
    });
    buffer.updateActiveGeneration(PeerType.SUBSCRIBER, 'a=ice-ufrag:old\r\n');
    buffer.push({
      peerType: PeerType.SUBSCRIBER,
      iceCandidate: candidate('new'),
      sessionId: 's',
    });
    buffer.updateActiveGeneration(PeerType.SUBSCRIBER, 'a=ice-ufrag:new\r\n');

    const got: (string | undefined)[] = [];
    buffer.subscriber.subscribe((c) =>
      got.push(c.usernameFragment ?? undefined),
    );
    assert.deepEqual(got, ['new']);

    buffer.push({
      peerType: PeerType.SUBSCRIBER,
      iceCandidate: candidate('new'),
      sessionId: 's',
    });
    assert.deepEqual(got, ['new', 'new']);
    buffer.dispose();
  });
});

describe('call client: call state', () => {
  it('lets the call grants override the capabilities', () => {
    const capabilities = applyCallGrants({
      ownCapabilities: ['send-audio', 'join-call'],
      callGrants: {
        canPublishAudio: false,
        canPublishVideo: true,
        canScreenshare: false,
      },
    });
    assert.deepEqual(capabilities, ['join-call', 'send-video']);
  });

  it('keeps a mute state reported while not JOINED and sends it once JOINED', async () => {
    const state = new CallState();
    state.setCallingState(CallingState.RECONNECTING);
    const sent: unknown[] = [];
    const sfuClient = {
      sessionId: 'session',
      updateMuteStates: async (muteStates: unknown) => {
        sent.push(muteStates);
      },
    } as unknown as StreamSfuClient;
    const sync = new MuteStateSync(
      'default:1',
      state,
      () => sfuClient,
      () => true,
    );
    await sync.notify(true, TrackType.AUDIO);
    assert.deepEqual(sent, []);
    state.setCallingState(CallingState.JOINED);
    await sync.flush();
    assert.deepEqual(sent, [[{ trackType: TrackType.AUDIO, muted: true }]]);
  });
});
