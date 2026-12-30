import type { PropsWithChildren } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import StreamAgentsShimmerView from '../native-specs/StreamAgentsShimmerViewNativeComponent';
import { useAgentTheme } from '../theme/context';
import { useReduceMotion } from './hooks/useReduceMotion';

type ShimmerProps = PropsWithChildren<{
  active?: boolean;
  /** The colour behind the content, which the sweep fades it into. The app's by default. */
  background?: string;
  style?: StyleProp<ViewStyle>;
}>;

/**
 * Sweeps the native shimmer across its content while `active`, for something still in progress.
 * The native shimmer paints behind its children, so it is laid over the content instead, with a
 * transparent base: the highlight has to cross the glyphs, which would otherwise hide it. It holds
 * still under Reduce Motion.
 */
export const Shimmer = ({
  active = true,
  background,
  children,
  style,
}: ShimmerProps) => {
  const { colors } = useAgentTheme();
  const reduceMotion = useReduceMotion();

  return (
    <View style={style}>
      {children}
      {active && !reduceMotion ? (
        <StreamAgentsShimmerView
          baseColor="transparent"
          duration={1200}
          gradientColor={background ?? colors.backgroundCoreApp}
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.shimmer]}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  // The native highlight band is soft and wide, so it is kept fairly strong over the text.
  shimmer: { opacity: 0.8 },
});
