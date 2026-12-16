import { StyleSheet, View } from 'react-native';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { A2UIChild } from '../surface/A2UINode';
import { useA2UITheme, usePalette } from './shared';

export const Card = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.subtleSurface },
        theme.card,
      ]}
    >
      <A2UIChild node={props.child} />
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: primitives.radiusLg, padding: primitives.spacingSm },
});
