import {
  type ChatOptionsListProps,
  chatOptionWords,
} from '@stream-io/stream-agents/react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { useAgentTheme } from '../../theme/context';

/**
 * The items of the chat options menu, one per option, each with its icon, title and description:
 * the counterpart of iOS's `ChatOptionsList`, for a picker of the app's own. `MessageComposer`'s
 * attach menu shows them as its agent actions.
 */
export const ChatOptionsList = ({
  onSelect,
  options,
  selectedId,
}: ChatOptionsListProps) => {
  const { t } = useAgentTranslation();
  const { chatOptions: theme } = useAgentTheme();

  return (
    <View style={[styles.list, theme?.list]}>
      {options.map((option) => (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: option.id === selectedId }}
          key={option.id}
          onPress={() => onSelect(option)}
          style={({ pressed }) => [
            styles.item,
            { opacity: pressed ? 0.7 : 1 },
            theme?.item,
          ]}
        >
          {option.icon ? (
            <View style={[styles.itemIcon, theme?.itemIcon]}>
              {option.icon}
            </View>
          ) : null}
          <View style={styles.itemText}>
            <Text
              style={[
                styles.itemTitle,
                { color: theme?.titleText },
                theme?.itemTitle,
              ]}
            >
              {chatOptionWords(option, t).title}
            </Text>
            {chatOptionWords(option, t).description ? (
              <Text
                style={[
                  styles.itemDescription,
                  { color: theme?.descriptionText },
                  theme?.itemDescription,
                ]}
              >
                {chatOptionWords(option, t).description}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  item: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingMd,
  },
  itemDescription: {
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  itemIcon: { alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1 },
  itemTitle: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  list: { gap: primitives.spacingMd, paddingVertical: primitives.spacingMd },
});
