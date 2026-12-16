import { StyleSheet, View } from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import { useA2UITheme, usePalette } from './shared';

export const Divider = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const vertical = textOf(props.axis) === 'vertical';
  return (
    <View
      style={[
        vertical ? styles.dividerVertical : styles.divider,
        { backgroundColor: palette.border },
        theme.divider,
      ]}
    />
  );
};

const styles = StyleSheet.create({
  divider: { alignSelf: 'stretch', height: StyleSheet.hairlineWidth },
  dividerVertical: { alignSelf: 'stretch', width: StyleSheet.hairlineWidth },
});
