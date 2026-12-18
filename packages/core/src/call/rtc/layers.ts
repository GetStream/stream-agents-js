import {
  AudioBitrateProfile,
  type PublishOption,
} from '../../generated/sfu/video/sfu/models/models.js';
import type { TrackPublishOptions } from './types.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/layers.ts (computeAudioLayers)
/**
 * Prepares the audio layer for the given track.
 * Based on the provided audio bitrate profile, we apply the appropriate bitrate.
 */
export const computeAudioLayers = (
  publishOption: PublishOption,
  options: TrackPublishOptions,
): RTCRtpEncodingParameters[] | undefined => {
  const { audioBitrateProfile } = options;
  const profileConfig = publishOption.audioBitrateProfiles?.find(
    (config) => config.profile === audioBitrateProfile,
  );
  const maxBitrate =
    profileConfig?.bitrate ||
    {
      [AudioBitrateProfile.VOICE_STANDARD_UNSPECIFIED]: 64_000,
      [AudioBitrateProfile.VOICE_HIGH_QUALITY]: 128_000,
      [AudioBitrateProfile.MUSIC_HIGH_QUALITY]: 128_000,
    }[audioBitrateProfile || AudioBitrateProfile.VOICE_STANDARD_UNSPECIFIED];

  return [{ maxBitrate }];
};
