import {
  Modal as NativeModal,
  Text as NativeText,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useReplyState } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { A2UIChild } from '../surface/A2UINode';
import { sharedStyles, usePalette } from './shared';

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
  sheet: { flex: 1, padding: primitives.spacingMd },
  sheetClose: { alignSelf: 'flex-end', paddingVertical: primitives.spacingXs },
});
