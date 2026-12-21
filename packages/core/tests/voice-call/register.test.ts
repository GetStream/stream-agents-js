import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { VoiceCallClient } from '../../src/call/voice-call.js';
import { registerMediaPlatform } from '../../src/voice.js';
import { pluggedVoiceCalls } from '../../src/voice-call/calls.js';
import { fakePlatform } from './fake-call.js';

describe('./voice wiring', () => {
  it('plugs in the audio-only call client as the entry is imported', () => {
    const { factory } = pluggedVoiceCalls();
    assert.ok(factory, 'a call client is plugged in');
    const call = factory({
      type: 'agent',
      id: 'session-1',
      credentials: {
        apiKey: 'key',
        userId: 'jane',
        token: () => Promise.resolve('token'),
      },
      platform: fakePlatform(),
    });
    assert.ok(call instanceof VoiceCallClient);
    assert.equal(call.cid, 'agent:session-1');
  });

  it('calls on the platform registered last', () => {
    const first = fakePlatform();
    const second = fakePlatform();
    registerMediaPlatform(first);
    assert.equal(pluggedVoiceCalls().platform, first);
    registerMediaPlatform(second);
    assert.equal(pluggedVoiceCalls().platform, second);
  });
});
