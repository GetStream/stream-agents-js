import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAIIcons } from '../icons';
import { Close } from '../internal/icons/Close';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';

export type EditingMessageChipProps = {
  readonly onCancel: () => void;
};

/** Says the person is editing a message they sent, with a button that cancels it. */
export const EditingMessageChip = ({ onCancel }: EditingMessageChipProps) => {
  const { t } = useAgentTranslation();
  const { chatOptions: theme, colors } = useAgentTheme();
  const { Edit } = useAIIcons();

  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: theme?.chipBackground },
        theme?.chip,
      ]}
      testID="ai-editing-message"
    >
      <View style={[styles.icon, theme?.chipIcon]}>
        <Edit color={theme?.chipText ?? colors.accentPrimary} size={14} />
      </View>
      <Text
        style={[styles.title, { color: theme?.chipText }, theme?.chipTitle]}
      >
        {t('composer.editing.label', 'Editing')}
      </Text>
      <Pressable
        accessibilityLabel={t(
          'composer.editing.cancel.accessibilityLabel',
          'Cancel editing',
        )}
        accessibilityRole="button"
        hitSlop={8}
        onPress={onCancel}
        style={[styles.removeButton, theme?.chipRemoveButton]}
      >
        <Close height={16} pathFill={theme?.chipText} width={16} />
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
    gap: primitives.spacingXxs,
    paddingHorizontal: primitives.spacingXs,
    paddingVertical: primitives.spacingXxs,
  },
  icon: { alignItems: 'center', justifyContent: 'center' },
  removeButton: { alignItems: 'center', justifyContent: 'center' },
  title: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightTight,
  },
});
