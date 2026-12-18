import type { VoiceCall, VoiceCallOptions } from '../../src/call/types.js';
import { VoiceCallClient } from '../../src/call/voice-call.js';

/**
 * Where the fake backend is, beyond what `VoiceCallOptions` carries (the coordinator is
 * `options.credentials.baseUrl`). The real client asks Stream's own hint URL; the factory
 * must let a test point it here instead.
 */
export interface TestEndpoints {
  /** Answers the location hint's HEAD with `X-Amz-Cf-Pop`. */
  readonly locationHintUrl: string;
}

export type CreateVoiceCall = (
  options: VoiceCallOptions,
  endpoints: TestEndpoints,
) => VoiceCall;

/**
 * The call client under test: the one seam between the scenarios and the call client. Left
 * undefined, every scenario that needs a real client is listed as `todo` and not run.
 */
export const createVoiceCall: CreateVoiceCall | undefined = (
  options,
  endpoints,
) =>
  new VoiceCallClient(options, { locationHintUrl: endpoints.locationHintUrl });
