import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';

import { useAgentTheme } from '../theme/context';
import { primitives } from './tokens';

/** The theme's styles for a dialog, such as `history`'s. */
export type DialogLook = {
  dialog?: ViewStyle;
  dialogTitle?: TextStyle;
  dialogButton?: ViewStyle;
  dialogButtonText?: TextStyle;
};

export const DialogButton = ({
  kind,
  label,
  look,
  onPress,
}: {
  readonly kind: 'destructive' | 'primary' | 'secondary';
  readonly label: string;
  readonly look: DialogLook | undefined;
  readonly onPress: () => void;
}) => {
  const { colors } = useAgentTheme();
  const { box, text } = {
    destructive: {
      box: { backgroundColor: colors.buttonDestructiveBg },
      text: colors.buttonDestructiveTextOnAccent,
    },
    primary: {
      box: { backgroundColor: colors.buttonPrimaryBg },
      text: colors.buttonPrimaryTextOnAccent,
    },
    secondary: {
      box: { borderColor: colors.buttonSecondaryBorder, borderWidth: 1 },
      text: colors.buttonSecondaryText,
    },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        box,
        { opacity: pressed ? 0.7 : 1 },
        look?.dialogButton,
      ]}
    >
      <Text
        style={[styles.buttonText, { color: text }, look?.dialogButtonText]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

/** A question over the whole screen. A press around it is a no. */
export const Dialog = ({
  actions,
  backdropTestID,
  cancelLabel,
  children,
  icon,
  look,
  onCancel,
  style,
  title,
}: {
  readonly actions: ReactNode;
  readonly backdropTestID: string;
  readonly cancelLabel: string;
  readonly children: ReactNode;
  /** Over the title. */
  readonly icon?: ReactNode;
  readonly look: DialogLook | undefined;
  readonly onCancel: () => void;
  readonly style?: ViewStyle | undefined;
  readonly title: string;
}) => {
  const { colors } = useAgentTheme();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.screen, { backgroundColor: colors.backgroundCoreScrim }]}
    >
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onCancel}
        style={StyleSheet.absoluteFill}
        testID={backdropTestID}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.dialog,
          { backgroundColor: colors.backgroundCoreElevation1 },
          style,
          look?.dialog,
        ]}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          style={styles.scroller}
        >
          <View style={styles.heading}>
            {icon}
            <View style={styles.words}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.title,
                  { color: colors.textPrimary },
                  look?.dialogTitle,
                ]}
              >
                {title}
              </Text>
              {children}
            </View>
          </View>
          <View style={styles.actions}>
            {actions}
            <DialogButton
              kind="secondary"
              label={cancelLabel}
              look={look}
              onPress={onCancel}
            />
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
};

/** A dialog's words under its title. */
export const dialogDescription: TextStyle = {
  fontSize: primitives.typographyFontSizeSm,
  lineHeight: primitives.typographyLineHeightNormal,
  textAlign: 'center',
};

const styles = StyleSheet.create({
  actions: { gap: primitives.spacingXs },
  button: {
    alignItems: 'center',
    borderRadius: 24,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: primitives.spacingMd,
  },
  buttonText: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  content: { gap: 32, padding: primitives.spacingXl, paddingTop: 32 },
  dialog: {
    borderRadius: 32,
    flexShrink: 1,
    maxWidth: '100%',
    overflow: 'hidden',
    width: 306,
  },
  heading: { alignItems: 'center', gap: primitives.spacingMd },
  screen: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: primitives.spacingMd,
  },
  scroller: { flexGrow: 0 },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  words: { alignSelf: 'stretch', gap: primitives.spacingXs },
});
