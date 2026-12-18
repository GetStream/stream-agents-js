import type { ICEServerResponse } from '../coordinator.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/rtcConfiguration.ts (toRtcConfiguration)
export const toRtcConfiguration = (
  config: ICEServerResponse[],
): RTCConfiguration => {
  return {
    bundlePolicy: 'max-bundle',
    iceServers: config.map((ice) => ({
      urls: ice.urls,
      username: ice.username,
      credential: ice.password,
    })),
  };
};
