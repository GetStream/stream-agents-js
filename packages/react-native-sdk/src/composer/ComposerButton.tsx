import type { ComponentType } from 'react';
import {
  type AccessibilityState,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';

import type { ComposerIconProps } from '../internal/icons/ComposerIcons';
import { useAgentTheme } from '../theme/context';

/** A plain button, a grey one, or the main one in the accent. */
export type ComposerButtonKind = 'plain' | 'secondary' | 'primary';

export type ComposerButtonProps = {
  readonly accessibilityLabel: string;
  readonly accessibilityState?: AccessibilityState | undefined;
  readonly Icon: ComponentType<ComposerIconProps>;
  readonly kind?: ComposerButtonKind | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly testID?: string | undefined;
  /** Leading buttons take 48 across; trailing ones 32, with the rest of 48 to press around them. */
  readonly leading?: boolean | undefined;
};

const TRAILING_SLOP = { bottom: 0, left: 8, right: 8, top: 0 };

/** One of the composer's round buttons: 32 across, in a 48 tall row. */
export const ComposerButton = ({
  accessibilityLabel,
  accessibilityState,
  disabled = false,
  Icon,
  kind = 'plain',
  leading = false,
  onPress,
  testID,
}: ComposerButtonProps) => {
  const { composer } = useAgentTheme();
  const muted = disabled && kind === 'primary';
  const background = muted
    ? composer.disabledButtonBackground
    : kind === 'primary'
      ? composer.primaryButtonBackground
      : kind === 'secondary'
        ? composer.secondaryButtonBackground
        : undefined;
  const iconColor = muted
    ? composer.disabledButtonIcon
    : kind === 'primary'
      ? composer.primaryButtonIcon
      : composer.icon;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ ...accessibilityState, disabled }}
      disabled={disabled}
      hitSlop={leading ? undefined : TRAILING_SLOP}
      onPress={onPress}
      style={({ pressed }) => [
        styles.target,
        { width: leading ? 48 : 32 },
        { opacity: pressed ? 0.7 : disabled && !muted ? 0.5 : 1 },
      ]}
      testID={testID}
    >
      <View
        collapsable={false}
        style={[
          styles.visual,
          { backgroundColor: background },
          composer.roundButton,
        ]}
      >
        <Icon color={iconColor ?? '#1A1B25'} />
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  target: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
  },
  visual: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
});
