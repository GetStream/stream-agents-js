import { useMemo } from 'react';

import { useAgentTheme } from '../../theme/context';

export const PHOTO_RADIUS = 20;

/** The card under a photo: its shadow, and what shows while the photo loads. */
export const usePhotoCard = () => {
  const { colors, message } = useAgentTheme();
  const backgroundColor =
    message?.attachmentImagePlaceholder ?? colors.backgroundCoreSurfaceSubtle;
  return useMemo(
    () => ({
      backgroundColor,
      borderRadius: PHOTO_RADIUS,
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.16)',
    }),
    [backgroundColor],
  );
};
