// The frame both tool cards share: a title and lines, what the card adds, its buttons, and the
// alert when an answer couldn't be sent. Each card brings its own words and theme slots.
import type { ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';

import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

type ToolCardStyles = {
  container?: ViewStyle;
  title?: TextStyle;
  message?: TextStyle;
  failure?: TextStyle;
  outcome?: TextStyle;
};

export const ToolCard = ({
  actions,
  busy,
  children,
  failure,
  icon,
  lines,
  outcome,
  style,
  testID,
  title,
}: {
  /** The buttons, or nothing once the card is answered. */
  readonly actions: ReactNode;
  readonly busy: boolean;
  /** What the card adds after its lines and outcome, before the buttons. */
  readonly children?: ReactNode;
  /** The alert under the buttons, when the answer couldn't be sent. */
  readonly failure: string | undefined;
  readonly icon: ReactNode;
  readonly lines: readonly string[];
  /** How the card's question ended, such as a sign-in, between the lines and the buttons. */
  readonly outcome?: string | undefined;
  readonly style: ToolCardStyles | undefined;
  readonly testID: string;
  readonly title: string;
}) => {
  const { colors, shapes } = useAgentTheme();
  return (
    <View
      accessibilityState={{ busy }}
      style={[
        styles.container,
        {
          backgroundColor: colors.backgroundCoreElevation1,
          borderColor: colors.borderCoreSubtle,
          borderRadius: shapes.card,
        },
        style?.container,
      ]}
      testID={testID}
    >
      <View style={styles.header}>
        {icon}
        <Text
          style={[styles.title, { color: colors.textPrimary }, style?.title]}
        >
          {title}
        </Text>
      </View>
      {lines.map((line) => (
        <Text
          key={line}
          style={[
            styles.message,
            { color: colors.textSecondary },
            style?.message,
          ]}
        >
          {line}
        </Text>
      ))}
      {outcome ? (
        <Text
          style={[
            styles.message,
            { color: colors.textSecondary },
            style?.outcome,
          ]}
        >
          {outcome}
        </Text>
      ) : null}
      {children}
      {actions ? <View style={styles.actions}>{actions}</View> : null}
      {failure ? (
        <Text
          accessibilityRole="alert"
          style={[
            styles.failure,
            { color: colors.accentError },
            style?.failure,
          ]}
        >
          {failure}
        </Text>
      ) : null}
    </View>
  );
};

/** A tool card's button: the filled one that agrees, or the outlined one that declines. */
export const ToolCardButton = ({
  disabled,
  label,
  onPress,
  primary = false,
  style,
  textStyle,
}: {
  readonly disabled: boolean;
  readonly label: string;
  readonly onPress: () => void;
  readonly primary?: boolean;
  readonly style: ViewStyle | undefined;
  readonly textStyle: TextStyle | undefined;
}) => {
  const { colors } = useAgentTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={BUTTON_HIT_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: colors.accentPrimary }
          : [
              styles.declineButton,
              { borderColor: colors.buttonSecondaryBorder },
            ],
        { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
        style,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: primary ? colors.textOnAccent : colors.buttonSecondaryText },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

// Drawn 40 tall in a row of 48, all of which can be pressed.
const BUTTON_HIT_SLOP = { bottom: 4, top: 4 };

const styles = StyleSheet.create({
  actions: {
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingVertical: primitives.spacingXxs,
  },
  button: {
    alignItems: 'center',
    borderRadius: 9999,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingXs,
  },
  buttonText: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  container: {
    borderWidth: 1,
    gap: primitives.spacingMd,
    padding: primitives.spacingMd,
  },
  declineButton: { borderWidth: 1 },
  failure: {
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightTight,
  },
  header: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: primitives.spacingXs,
  },
  message: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  title: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
