import { formatMediaDuration } from '@stream-io/stream-agents/react';
import { StyleSheet, Text, View } from 'react-native';

import {
  PauseFilledIcon,
  PlayFilledIcon,
  RetryIcon,
  VideoFilledIcon,
} from '../../internal/icons/ComposerIcons';
import { Shimmer } from '../../internal/Shimmer';
import { Spinner } from '../../internal/Spinner';
import { primitives } from '../../internal/tokens';
import { useAgentTheme } from '../../theme/context';
import { PHOTO_RADIUS } from './photoStyles';

export const PlayIndicator = ({ playing }: { playing: boolean }) => {
  const { colors, message } = useAgentTheme();
  const Icon = playing ? PauseFilledIcon : PlayFilledIcon;
  return (
    <View pointerEvents="none" style={styles.center}>
      <View
        style={[
          styles.play,
          { backgroundColor: colors.controlPlayButtonBg },
          message?.media?.playButton,
        ]}
        testID={playing ? 'ai-video-pause' : 'ai-video-play'}
      >
        <Icon color={colors.textOnAccent} size={20} />
      </View>
    </View>
  );
};

/** A video's length, or how far it is while it plays. */
export const DurationBadge = ({ seconds }: { seconds: number | undefined }) => {
  const { colors, message } = useAgentTheme();
  if (seconds === undefined) return null;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.badge,
        { backgroundColor: colors.backgroundCoreInverse },
        message?.media?.badge,
      ]}
    >
      <VideoFilledIcon color={colors.textOnInverse} />
      <Text
        style={[
          styles.badgeText,
          { color: colors.textOnInverse },
          message?.media?.badgeText,
        ]}
      >
        {formatMediaDuration(seconds)}
      </Text>
    </View>
  );
};

/** What a video without a thumbnail shows until it plays. */
export const BlankCard = () => {
  const { colors } = useAgentTheme();
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.cover,
        { backgroundColor: colors.backgroundCoreSurfaceDefault },
      ]}
      testID="ai-video-blank"
    />
  );
};

/** Over a video that loads: a sweep where nothing shows yet, and a spinner. */
export const LoadingOverlay = ({ covers }: { covers: boolean }) => {
  const { colors } = useAgentTheme();
  return (
    <View pointerEvents="none" style={styles.center} testID="ai-video-loading">
      {covers ? (
        <Shimmer
          background={colors.backgroundCoreOverlayLight}
          style={[
            StyleSheet.absoluteFill,
            styles.cover,
            { backgroundColor: colors.backgroundCoreSurfaceDefault },
          ]}
        />
      ) : null}
      <View
        style={[styles.spinner, { backgroundColor: colors.backgroundCoreApp }]}
      >
        <Spinner
          color={colors.accentPrimary}
          size={24}
          track={colors.borderCoreDefault}
        />
      </View>
    </View>
  );
};

export const FailedOverlay = () => {
  const { colors } = useAgentTheme();
  return (
    <View pointerEvents="none" style={styles.center} testID="ai-video-failed">
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.cover,
          { backgroundColor: colors.backgroundCoreOverlayLight },
        ]}
      />
      <View
        style={[
          styles.retry,
          {
            backgroundColor: colors.accentError,
            borderColor: colors.controlRemoveControlBorder,
          },
        ]}
      >
        <RetryIcon color={colors.textOnAccent} size={16} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    borderRadius: 10,
    bottom: primitives.spacingXs,
    end: primitives.spacingXs,
    flexDirection: 'row',
    gap: primitives.spacingXxs,
    height: 20,
    paddingHorizontal: primitives.spacingXs,
    position: 'absolute',
  },
  badgeText: {
    fontSize: primitives.typographyFontSizeXxs,
    fontVariant: ['tabular-nums'],
    fontWeight: '700',
    includeFontPadding: false,
  },
  center: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: { borderRadius: PHOTO_RADIUS, overflow: 'hidden' },
  play: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  // Its border goes around the 32 the design gives it.
  retry: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 2,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  spinner: { borderRadius: 12, height: 24, width: 24 },
});
