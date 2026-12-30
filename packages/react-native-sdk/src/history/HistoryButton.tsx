import type { ComponentRef, Ref } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { AIIcon } from '../icons';
import { shadowColorOf } from '../internal/shadow';
import { useAgentTheme } from '../theme/context';

/** A round button of the history: 40 across, in 48 that can be pressed. */
export const HistoryButton = ({
  expanded,
  floating = false,
  Icon,
  label,
  onPress,
  ref,
}: {
  /** Whether what it opens is open, for a button that opens something. */
  readonly expanded?: boolean;
  /** Over the conversation rather than in the history. */
  readonly floating?: boolean;
  readonly Icon: AIIcon;
  readonly label: string;
  readonly onPress: () => void;
  readonly ref?: Ref<ComponentRef<typeof View>>;
}) => {
  const { colors, history } = useAgentTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      onPress={onPress}
      ref={ref}
      style={styles.target}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.visual,
            {
              backgroundColor: colors.backgroundCoreElevation1,
              borderColor: colors.buttonSecondaryBorder,
            },
            floating && [
              styles.floating,
              { shadowColor: shadowColorOf(colors) },
            ],
            history?.button,
          ]}
        >
          {pressed || expanded ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.overlay,
                { backgroundColor: colors.backgroundUtilitySelected },
              ]}
            />
          ) : null}
          <Icon color={colors.buttonSecondaryText} size={20} />
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  floating: {
    elevation: 3,
    shadowOffset: { height: 2, width: 0 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  overlay: { borderRadius: 20 },
  target: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  visual: {
    alignItems: 'center',
    borderRadius: 20,
    borderWidth: 1,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
});
