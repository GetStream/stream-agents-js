import {
  Modal as NativeModal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  View,
  type ViewStyle,
} from 'react-native';

import { isRecord } from '@stream-io/stream-agents/react';
import { textOf, useReplyState } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { A2UIAxisContext } from '../surface/context';
import { A2UIChild, A2UIChildren } from '../surface/A2UINode';
import { sharedStyles, tint, useA2UITheme, usePalette } from './shared';

const JUSTIFY: Record<string, ViewStyle['justifyContent']> = {
  center: 'center',
  end: 'flex-end',
  spaceAround: 'space-around',
  spaceBetween: 'space-between',
  spaceEvenly: 'space-evenly',
  start: 'flex-start',
  stretch: 'flex-start',
};

const ALIGN: Record<string, ViewStyle['alignItems']> = {
  center: 'center',
  end: 'flex-end',
  start: 'flex-start',
  stretch: 'stretch',
};

const Flex = ({
  direction,
  props,
}: A2UIComponentProps & { direction: 'column' | 'row' }) => (
  <A2UIAxisContext.Provider value={direction}>
    <View
      style={[
        sharedStyles.flex,
        {
          alignItems:
            ALIGN[textOf(props.align)] ??
            (direction === 'row' ? 'center' : 'stretch'),
          flexDirection: direction,
          justifyContent: JUSTIFY[textOf(props.justify)] ?? 'flex-start',
        },
      ]}
    >
      <A2UIChildren nodes={props.children} />
    </View>
  </A2UIAxisContext.Provider>
);

export const Row = (props: A2UIComponentProps) => (
  <Flex {...props} direction="row" />
);

export const Column = (props: A2UIComponentProps) => (
  <Flex {...props} direction="column" />
);

export const List = ({ props }: A2UIComponentProps) => {
  const horizontal = textOf(props.direction) === 'horizontal';
  const align = ALIGN[textOf(props.align)] ?? 'stretch';
  if (!horizontal) {
    return (
      <View style={[sharedStyles.flex, { alignItems: align }]}>
        <A2UIChildren nodes={props.children} />
      </View>
    );
  }
  return (
    <A2UIAxisContext.Provider value="row">
      <ScrollView
        contentContainerStyle={[
          sharedStyles.flex,
          styles.row,
          { alignItems: align },
        ]}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        <A2UIChildren nodes={props.children} />
      </ScrollView>
    </A2UIAxisContext.Provider>
  );
};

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

export const Modal = ({ props }: A2UIComponentProps) => {
  const { t } = useAgentTranslation();
  const palette = usePalette();
  const [open, setOpen] = useReplyState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
        <View pointerEvents="none">
          <A2UIChild node={props.trigger} />
        </View>
      </Pressable>
      <NativeModal
        animationType="slide"
        onRequestClose={() => setOpen(false)}
        presentationStyle="pageSheet"
        visible={open}
      >
        <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
          <Pressable
            accessibilityRole="button"
            hitSlop={12}
            onPress={() => setOpen(false)}
            style={styles.sheetClose}
          >
            <NativeText
              style={[sharedStyles.buttonText, { color: palette.accent }]}
            >
              {t('common.close.label', 'Close')}
            </NativeText>
          </Pressable>
          <ScrollView contentContainerStyle={sharedStyles.flex}>
            <A2UIChild node={props.content} />
          </ScrollView>
        </View>
      </NativeModal>
    </>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: primitives.radiusLg, padding: primitives.spacingSm },
  row: { flexDirection: 'row' },
  sheet: { flex: 1, padding: primitives.spacingMd },
  sheetClose: { alignSelf: 'flex-end', paddingVertical: primitives.spacingXs },
  tabs: { gap: primitives.spacingXs, paddingBottom: primitives.spacingXs },
});
