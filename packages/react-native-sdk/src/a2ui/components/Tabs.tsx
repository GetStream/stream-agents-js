import {
  Text as NativeText,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { isRecord } from '@stream-io/stream-agents/react';
import { textOf, useReplyState } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { A2UIChild } from '../surface/A2UINode';
import { sharedStyles, tint, useA2UITheme, usePalette } from './shared';

export const Tabs = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const tabs = Array.isArray(props.tabs) ? props.tabs.filter(isRecord) : [];
  const [selected, setSelected] = useReplyState(0);
  const current = tabs[Math.min(selected, tabs.length - 1)];
  return (
    <View style={sharedStyles.flex}>
      <ScrollView
        accessibilityRole="tablist"
        contentContainerStyle={styles.tabs}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {tabs.map((tab, index) => {
          const isSelected = tab === current;
          return (
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              key={index}
              onPress={() => setSelected(index)}
              style={[
                sharedStyles.capsule,
                {
                  backgroundColor: isSelected
                    ? tint(palette.accent, 0.15)
                    : 'transparent',
                },
                theme.tab,
              ]}
            >
              <NativeText
                style={[
                  sharedStyles.capsuleText,
                  {
                    color: isSelected ? palette.accent : palette.secondaryText,
                  },
                  theme.tabText,
                ]}
              >
                {textOf(tab.title)}
              </NativeText>
            </Pressable>
          );
        })}
      </ScrollView>
      {current ? <A2UIChild node={current.child} /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  tabs: { gap: primitives.spacingXs, paddingBottom: primitives.spacingXs },
});
