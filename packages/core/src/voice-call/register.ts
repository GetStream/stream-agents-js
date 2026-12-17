import type { MediaPlatform } from '../call/media-platform.js';
import { VoiceCallClient } from '../call/voice-call.js';
import { plugVoiceCalls } from './calls.js';

/** @internal Plugs the audio-only call client in, once, as importing `./voice` does. */
export function plugCallClient(): void {
  plugVoiceCalls({ factory: (options) => new VoiceCallClient(options) });
}

/**
 * Hands `./voice` the platform its calls run on: peer connections, the microphone, network
 * changes and the audio session. `@stream-io/stream-agents-react-native` calls it as it loads,
 * so an app never does; a platform registered later replaces the one before it for the calls
 * joined after.
 */
export function registerMediaPlatform(platform: MediaPlatform): void {
  plugVoiceCalls({ platform });
}
