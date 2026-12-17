import { useMemo } from 'react';
import {
  Pressable,
  StyleSheet,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import {
  errorsOf,
  followUpPlaceOf,
  textOf,
} from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { A2UIChild } from '../surface/A2UINode';
import {
  A2UILabelContext,
  Problems,
  sharedStyles,
  useA2UITheme,
  usePalette,
} from './shared';

export const Button = ({ node, props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const variant = textOf(props.variant);
  const errors = errorsOf(props);
  const disabled = props.isValid === false;
  const action =
    typeof props.action === 'function'
      ? (props.action as () => unknown)
      : undefined;
  const look: { container: ViewStyle; text: TextStyle } =
    variant === 'primary'
      ? {
          container: { backgroundColor: palette.accent },
          text: { color: palette.onAccent },
        }
      : variant === 'borderless'
        ? {
            container: styles.borderless,
            text: { color: palette.accent },
          }
        : {
            container: { backgroundColor: palette.subtleSurface },
            text: { color: palette.text },
          };
  const label = useMemo<TextStyle>(
    () => ({ ...sharedStyles.buttonText, ...look.text, ...theme.buttonText }),
    [look.text, theme.buttonText],
  );
  // A follow-up is a row of its own across the reply, parted from the one before by a hairline.
  const followUp =
    variant === 'borderless' ? followUpPlaceOf(node.context) : undefined;
  return (
    <View
      style={[
        sharedStyles.field,
        followUp && styles.followUp,
        followUp === 'after' && [
          styles.followUpAfter,
          { borderTopColor: palette.border },
        ],
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled || !action}
        onPress={() => void action?.()}
        style={({ pressed }) => [
          styles.button,
          look.container,
          followUp && styles.followUpButton,
          theme.button,
          { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
        ]}
      >
        <A2UILabelContext.Provider value={label}>
          <A2UIChild node={props.child} />
        </A2UILabelContext.Provider>
      </Pressable>
      <Problems errors={errors} />
    </View>
  );
};

const styles = StyleSheet.create({
  borderless: { paddingHorizontal: 0 },
  followUp: { alignSelf: 'stretch' },
  followUpAfter: { borderTopWidth: StyleSheet.hairlineWidth },
  followUpButton: { alignItems: 'flex-start', alignSelf: 'stretch' },
  button: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: 10,
  },
});
