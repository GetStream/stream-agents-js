import {
  type ChatOption,
  chatOptionWords,
} from '@stream-io/stream-agents/react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Close } from '../../internal/icons/Close';
import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { useAgentTheme } from '../../theme/context';

export type SelectedChatOptionChipProps = {
  readonly option: ChatOption;
  readonly onRemove: () => void;
  readonly disabled?: boolean | undefined;
};

/** The way to ask the person picked, with a button that takes it back. */
export const SelectedChatOptionChip = ({
  disabled,
  onRemove,
  option,
}: SelectedChatOptionChipProps) => {
  const { t } = useAgentTranslation();
  const { chatOptions: theme } = useAgentTheme();
  const shown = chatOptionWords(option, t);
  const title = shown.shortTitle ?? shown.title;

  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: theme?.chipBackground },
        theme?.chip,
      ]}
      testID="ai-selected-chat-option"
    >
      {option.icon ? (
        <View style={[styles.chipIcon, theme?.chipIcon]}>{option.icon}</View>
      ) : null}
      <Text
        style={[styles.chipTitle, { color: theme?.chipText }, theme?.chipTitle]}
      >
        {title}
      </Text>
      <Pressable
        accessibilityLabel={t(
          'composer.chatOptions.remove.accessibilityLabel',
          'Remove {{ title }}',
          { title },
        )}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={onRemove}
        style={[styles.chipRemoveButton, theme?.chipRemoveButton]}
      >
        <Close height={20} pathFill={theme?.chipText} width={20} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: primitives.radiusXl,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    padding: primitives.spacingXs,
  },
  chipIcon: { alignItems: 'center', justifyContent: 'center' },
  chipRemoveButton: { alignItems: 'center', justifyContent: 'center' },
  chipTitle: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
