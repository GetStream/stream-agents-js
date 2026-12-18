import { TrackType } from '../../generated/sfu/video/sfu/models/models.js';

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/tracks.ts (toTrackType)
export const toTrackType = (trackType: string): TrackType | undefined => {
  switch (trackType) {
    case 'TRACK_TYPE_AUDIO':
      return TrackType.AUDIO;
    case 'TRACK_TYPE_VIDEO':
      return TrackType.VIDEO;
    case 'TRACK_TYPE_SCREEN_SHARE':
      return TrackType.SCREEN_SHARE;
    case 'TRACK_TYPE_SCREEN_SHARE_AUDIO':
      return TrackType.SCREEN_SHARE_AUDIO;
    default:
      return undefined;
  }
};

// Ported from stream-video-js@87866c1d9 packages/client/src/rtc/helpers/tracks.ts (isAudioTrackType)
export const isAudioTrackType = (trackType: TrackType): boolean =>
  trackType === TrackType.AUDIO || trackType === TrackType.SCREEN_SHARE_AUDIO;
