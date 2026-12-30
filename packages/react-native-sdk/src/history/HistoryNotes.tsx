import { type ReactNode, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewProps,
} from 'react-native';

import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import type { AIIcon } from '../icons';
import { useAgentTranslation } from '../i18n';
import { Shimmer } from '../internal/Shimmer';
import { primitives } from '../internal/tokens';
import {
  keyboardOverlapOf,
  useKeyboardFrame,
} from '../session/chat-list/useKeyboardOverlap';
import { useAgentTheme } from '../theme/context';

/** How long a read takes before placeholders show, so a quick one doesn't flash them. */
const PLACEHOLDERS_AFTER_MS = 300;
/** As many as fill the list's room in the design. */
const PLACEHOLDER_ROWS = 11;

/**
 * The list's room, for what shows there in place of rows: as much of it as the keyboard leaves.
 * It ends `bottomOffset` above the bottom of the screen.
 */
export const HistoryRoom = ({
  bottomOffset,
  children,
}: {
  readonly bottomOffset: number;
  readonly children: ReactNode;
}) => {
  const keyboard = useKeyboardFrame();
  const room = useAnimatedStyle(() => ({
    bottom: keyboardOverlapOf(keyboard.value, bottomOffset),
  }));
  return (
    <Animated.View pointerEvents="box-none" style={[styles.room, room]}>
      {children}
    </Animated.View>
  );
};

/** What the list's room says when it has no rows. */
export const HistoryNote = ({
  children,
  description,
  Icon,
  title,
  ...props
}: Pick<ViewProps, 'accessibilityLiveRegion' | 'accessibilityRole'> & {
  readonly children?: ReactNode;
  readonly description?: string;
  readonly Icon: AIIcon;
  readonly title: string;
}) => {
  const { colors, history } = useAgentTheme();
  return (
    <View style={[styles.note, history?.note]} {...props}>
      <Icon color={colors.textTertiary} size={32} />
      <View style={styles.words}>
        <Text
          style={[
            styles.title,
            { color: colors.textPrimary },
            history?.noteTitle,
          ]}
        >
          {title}
        </Text>
        {description ? (
          <Text
            style={[
              styles.description,
              { color: colors.textSecondary },
              history?.noteDescription,
            ]}
          >
            {description}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
};

/** Reads again what could not be read. */
export const HistoryRetry = ({ onPress }: { readonly onPress: () => void }) => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.retry,
        {
          borderColor: colors.buttonSecondaryBorder,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text style={[styles.title, { color: colors.buttonSecondaryText }]}>
        {t('common.retry.label', 'Retry')}
      </Text>
    </Pressable>
  );
};

export const HistoryPlaceholder = () => {
  const { colors } = useAgentTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.placeholder}
      testID="ai-history-placeholder"
    >
      <Shimmer background={colors.backgroundCoreElevation1} style={styles.bar}>
        <View
          style={[
            styles.fill,
            { backgroundColor: colors.backgroundCoreSurfaceDefault },
          ]}
        />
      </Shimmer>
    </View>
  );
};

/** The rows to come, once reading them has taken a moment. */
export const HistoryPlaceholders = () => {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), PLACEHOLDERS_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown
    ? Array.from({ length: PLACEHOLDER_ROWS }, (_, at) => (
        <HistoryPlaceholder key={at} />
      ))
    : null;
};

const styles = StyleSheet.create({
  bar: {
    alignSelf: 'flex-start',
    borderRadius: primitives.radiusMd,
    height: 20,
    overflow: 'hidden',
    width: '67%',
  },
  description: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  fill: { flex: 1 },
  note: {
    alignItems: 'center',
    alignSelf: 'center',
    flex: 1,
    gap: primitives.spacingSm,
    justifyContent: 'center',
    padding: primitives.spacingMd,
    width: 232,
  },
  placeholder: {
    height: 48,
    justifyContent: 'center',
    paddingHorizontal: primitives.spacingMd,
  },
  retry: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: primitives.spacingMd,
  },
  room: {
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
  },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  words: { gap: primitives.spacingXs },
});
