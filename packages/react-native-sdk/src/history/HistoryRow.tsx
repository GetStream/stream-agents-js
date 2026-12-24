import type { AgentHistoryItem } from '@stream-io/stream-agents';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

type HistoryRowProps = {
  /** Whether it is the conversation on screen. */
  readonly isSelected: boolean;
  readonly item: AgentHistoryItem;
  readonly onOpen: (item: AgentHistoryItem) => void;
};

/** One conversation of the history: its title, which opens it. */
export const HistoryRow = memo(
  ({ isSelected, item, onOpen }: HistoryRowProps) => {
    const { t } = useAgentTranslation();
    const { colors, history } = useAgentTheme();
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        onPress={() => onOpen(item)}
        style={styles.target}
      >
        {({ pressed }) => (
          <View
            style={[
              styles.row,
              (isSelected || pressed) && {
                backgroundColor: colors.backgroundUtilitySelected,
              },
              history?.row,
              isSelected && history?.selectedRow,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.title,
                { color: colors.textPrimary },
                history?.rowTitle,
              ]}
            >
              {item.title ?? t('history.untitled.label', 'New conversation')}
            </Text>
          </View>
        )}
      </Pressable>
    );
  },
);
HistoryRow.displayName = 'HistoryRow';

const styles = StyleSheet.create({
  row: {
    borderRadius: primitives.radiusLg,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: primitives.spacingSm,
    paddingVertical: primitives.spacingXs,
  },
  target: { paddingHorizontal: primitives.spacingXxs },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
