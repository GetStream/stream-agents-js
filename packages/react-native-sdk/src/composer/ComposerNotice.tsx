import { useEffect } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';

import {
  ExclamationCircleIcon,
  ExclamationTriangleFillIcon,
  InfoIcon,
} from '../internal/icons/ComposerIcons';
import { FADE_IN, FADE_OUT, SETTLE } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme';

export type ComposerNoticeKind = 'info' | 'error' | 'warning';

export type ComposerNoticeProps = {
  readonly kind: ComposerNoticeKind;
  readonly text: string;
  /** The notice's button, such as "Retry". */
  readonly action?: { readonly label: string; readonly onPress: () => void };
  readonly testID?: string;
};

/**
 * A line above the composer that says why the photos picked can't be sent yet, or why no more can
 * be added, with a button that fixes it where there is one. Screen readers hear it as it shows.
 */
export const ComposerNotice = ({
  action,
  kind,
  testID,
  text,
}: ComposerNoticeProps) => {
  const {
    colors: {
      accentError,
      accentPrimary,
      accentPrimarySubtle,
      accentWarning,
      backgroundUtilityErrorSubtle,
      backgroundUtilityWarningSubtle,
      buttonPrimaryText,
      textPrimary,
    },
  } = useAgentTheme();

  useEffect(() => {
    // TalkBack reads the live region; VoiceOver has none.
    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(text);
    }
  }, [text]);

  const { background, color, Icon } =
    kind === 'error'
      ? {
          background: backgroundUtilityErrorSubtle,
          color: accentError,
          Icon: ExclamationCircleIcon,
        }
      : kind === 'warning'
        ? {
            background: backgroundUtilityWarningSubtle,
            color: accentWarning,
            Icon: ExclamationTriangleFillIcon,
          }
        : {
            background: accentPrimarySubtle,
            color: accentPrimary,
            Icon: InfoIcon,
          };

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      entering={FADE_IN}
      exiting={FADE_OUT}
      layout={SETTLE}
      style={[styles.notice, { backgroundColor: background }]}
      testID={testID}
    >
      <Icon color={color} />
      <View style={styles.content}>
        <Text style={[styles.text, { color: textPrimary }]}>{text}</Text>
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.action,
            { opacity: pressed ? 0.6 : 1 },
          ]}
          testID={testID ? `${testID}-action` : undefined}
        >
          <Text style={[styles.actionLabel, { color: buttonPrimaryText }]}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: primitives.spacingMd,
  },
  actionLabel: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightTight,
  },
  content: {
    flex: 1,
    paddingEnd: primitives.spacingXs,
    paddingVertical: primitives.spacingSm,
  },
  notice: {
    alignItems: 'center',
    borderRadius: primitives.radiusMd,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    marginBottom: primitives.spacingSm,
    marginHorizontal: primitives.spacingXxs,
    minHeight: 46,
    paddingEnd: primitives.spacingXxs,
    paddingStart: primitives.spacingSm,
  },
  text: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightTight,
  },
});
