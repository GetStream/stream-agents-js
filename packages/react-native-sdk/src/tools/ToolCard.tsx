// The frame both tool cards share: a title and lines, what the card adds, its buttons, and the
// alert when an answer couldn't be sent. Each card brings its own words and theme slots.
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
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
          borderColor: colors.borderCoreDefault,
          borderRadius: shapes.card,
        },
        style?.container,
      ]}
      testID={testID}
    >
      <View style={styles.text}>
        <Text
          style={[styles.title, { color: colors.textPrimary }, style?.title]}
        >
          {title}
        </Text>
        {lines.map((line) => (
          <Text
            key={line}
            style={[
              styles.message,
              { color: colors.textTertiary },
              style?.message,
            ]}
          >
            {line}
          </Text>
        ))}
      </View>
      {outcome ? (
        <Text
          style={[
            styles.message,
            { color: colors.textTertiary },
            style?.outcome,
          ]}
        >
          {outcome}
        </Text>
      ) : null}
      {children}
      {actions ? (
        <View style={styles.actions}>
          {actions}
          {busy ? (
            <ActivityIndicator color={colors.textTertiary} size="small" />
          ) : null}
        </View>
      ) : null}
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
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: colors.accentPrimary }
          : [styles.declineButton, { borderColor: colors.borderCoreDefault }],
        { opacity: pressed ? 0.7 : 1 },
        style,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: primary ? colors.textOnAccent : colors.textPrimary },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  button: {
    alignItems: 'center',
    borderRadius: 9999,
    justifyContent: 'center',
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  buttonText: { fontSize: primitives.typographyFontSizeSm, fontWeight: '600' },
  container: { borderWidth: 1, gap: 12, padding: 12 },
  declineButton: { borderWidth: 1 },
  failure: { fontSize: primitives.typographyFontSizeXs },
  message: {
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  text: { gap: 4 },
  title: {
    fontSize: primitives.typographyFontSizeSm,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
