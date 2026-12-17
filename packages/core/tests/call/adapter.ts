import type { VoiceCall, VoiceCallOptions } from '../../src/call/types.js';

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
 * The call client under test: the one seam between the scenarios and S4's code. Until it is
 * filled in, every scenario that needs a real client is listed as `todo` and not run.
 *
 * Fill it in like this, with whatever S4's factory and its option for the hint URL are named:
 *
 *     import { createVoiceCall as create } from '../../src/call/voice-call.js';
 *     export const createVoiceCall: CreateVoiceCall | undefined = (options, endpoints) =>
 *       create({ ...options, locationHintUrl: endpoints.locationHintUrl });
 */
export const createVoiceCall: CreateVoiceCall | undefined = undefined;
