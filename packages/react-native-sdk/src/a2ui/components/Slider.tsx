import { useMemo, useRef } from 'react';
import {
  type DimensionValue,
  PanResponder,
  StyleSheet,
  View,
} from 'react-native';
import { textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import { FieldLabel, setterOf, sharedStyles, usePalette } from './shared';

export const Slider = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const min = typeof props.min === 'number' ? props.min : 0;
  const max =
    typeof props.max === 'number' && props.max > min ? props.max : min + 100;
  const steps =
    typeof props.steps === 'number' && props.steps > 0
      ? props.steps
      : undefined;
  const value = Math.min(
    Math.max(typeof props.value === 'number' ? props.value : min, min),
    max,
  );
  const setValue = setterOf(props, 'value');
  const width = useRef(0);
  const set = useRef(setValue);
  set.current = setValue;
  const valueAt = (x: number) => {
    const share =
      width.current > 0 ? Math.min(Math.max(x / width.current, 0), 1) : 0;
    const raw = min + share * (max - min);
    if (!steps) return raw;
    const step = (max - min) / steps;
    return min + Math.round((raw - min) / step) * step;
  };
  const valueAtRef = useRef(valueAt);
  valueAtRef.current = valueAt;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: ({ nativeEvent }) =>
          set.current?.(valueAtRef.current(nativeEvent.locationX)),
        onPanResponderMove: ({ nativeEvent }) =>
          set.current?.(valueAtRef.current(nativeEvent.locationX)),
        onPanResponderTerminationRequest: () => false,
        onStartShouldSetPanResponder: () => true,
      }),
    [],
  );
  const share = `${((value - min) / (max - min)) * 100}%` as DimensionValue;
  const step = steps ? (max - min) / steps : (max - min) / 10;
  return (
    <View style={sharedStyles.field}>
      <FieldLabel text={textOf(props.label)} />
      <View
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityRole="adjustable"
        accessibilityValue={{ max, min, now: value }}
        onAccessibilityAction={({ nativeEvent }) =>
          setValue?.(
            Math.min(
              Math.max(
                value + (nativeEvent.actionName === 'increment' ? step : -step),
                min,
              ),
              max,
            ),
          )
        }
        onLayout={({ nativeEvent }) => {
          width.current = nativeEvent.layout.width;
        }}
        style={styles.slider}
        {...responder.panHandlers}
      >
        <View style={[styles.track, { backgroundColor: palette.border }]}>
          <View
            style={[
              styles.trackFill,
              { backgroundColor: palette.accent, width: share },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              backgroundColor: palette.surface,
              borderColor: palette.accent,
              left: share,
            },
          ]}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  slider: { height: 32, justifyContent: 'center' },
  thumb: {
    borderRadius: 11,
    borderWidth: 2,
    height: 22,
    marginLeft: -11,
    position: 'absolute',
    width: 22,
  },
  track: { borderRadius: 2, height: 4, overflow: 'hidden' },
  trackFill: { height: 4 },
});
