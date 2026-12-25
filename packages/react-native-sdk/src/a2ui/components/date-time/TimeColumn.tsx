import type React from 'react';
import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { primitives } from '../../../internal/tokens';
import type { DateTimeInputViewProps } from './DateTimeInputView';
import { two } from './moment';

export const TIME_HEIGHT = 180;

/** One of the time's lists, opening on the value it holds. */
export const TimeColumn = ({
  chosen,
  items,
  onChoose,
  palette,
}: {
  items: number[];
  onChoose: (item: number) => void;
  palette: DateTimeInputViewProps['palette'];
  chosen?: number | undefined;
}) => {
  const list = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const placed = useRef(false);
  return (
    <ScrollView
      contentContainerStyle={styles.timeColumn}
      ref={list}
      style={styles.timeList}
    >
      {items.map((item) => {
        const isChosen = chosen === item;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isChosen }}
            key={item}
            // The sheet opens with the chosen value in the middle of its list, once.
            onLayout={
              isChosen
                ? ({ nativeEvent: { layout } }) => {
                    if (placed.current) return;
                    placed.current = true;
                    list.current?.scrollTo({
                      animated: false,
                      y: Math.max(
                        0,
                        layout.y - (TIME_HEIGHT - layout.height) / 2,
                      ),
                    });
                  }
                : undefined
            }
            onPress={() => onChoose(item)}
            style={[
              styles.timeItem,
              isChosen && { backgroundColor: palette.accent },
            ]}
          >
            <Text
              style={[
                styles.timeText,
                { color: isChosen ? palette.onAccent : palette.text },
              ]}
            >
              {two(item)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  timeColumn: { gap: 2 },
  timeItem: {
    alignItems: 'center',
    borderRadius: primitives.radiusMd,
    paddingVertical: 8,
  },
  timeList: { flex: 1 },
  timeText: { fontSize: primitives.typographyFontSizeMd },
});
