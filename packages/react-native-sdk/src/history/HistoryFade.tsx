import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** The rows fading into `color` as they scroll under the search. */
export const HistoryFade = ({ color }: { readonly color: string }) => {
  const id = `history-fade-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <View pointerEvents="none" style={styles.fade}>
      <Svg
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
        viewBox="0 0 1 1"
      >
        <Defs>
          <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={1} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect fill={`url(#${id})`} height={1} width={1} />
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  // As high as the room over the first group's title, so it covers nothing before a scroll.
  fade: { height: 16, left: 0, position: 'absolute', right: 0, top: 0 },
});
