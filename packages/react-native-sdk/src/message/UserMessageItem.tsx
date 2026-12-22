import { useContext } from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAIIcons } from '../icons';
import { primitives } from '../internal/tokens';
import { type UserMessageParams } from '../session/component-factory/types';
import { useComponentOverrides } from '../session/component-factory/context';
import { AIMessageAttachmentView } from './AIMessageAttachmentView';
import { EditingComposerContext } from '../session/editing';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { AIBranchSwitcher } from './AIBranchSwitcher';

export type UserMessageItemProps = UserMessageParams;

/**
 * A message the person sent: its attachments, then its text in a bubble on the trailing side, and
 * a ‹ i/n › switcher under it when it has several versions. With `onEdit`, its edit button puts
 * the text in the composer of the `MessageList` around it, and sending from there saves the edit.
 */
export const UserMessageItem = ({
  attachments,
  branch,
  onEdit,
  text,
}: UserMessageItemProps) => {
  const { t } = useAgentTranslation();
  const { colors, message, shapes } = useAgentTheme();
  const { Attachment = AIMessageAttachmentView } = useComponentOverrides();
  const { Edit } = useAIIcons();
  const composer = useContext(EditingComposerContext);
  const styles = message?.userMessage;
  const edit =
    onEdit && composer ? () => composer.startEditing(text, onEdit) : undefined;

  return (
    <View
      style={[defaultStyles.container, styles?.container]}
      testID="ai-user-message"
    >
      {attachments.length > 0 ? (
        <View style={[defaultStyles.attachments, styles?.attachments]}>
          {attachments.map((attachment, index) => (
            <Attachment
              attachment={attachment}
              key={`${index}-${attachment.url ?? ''}`}
              role="user"
            />
          ))}
        </View>
      ) : null}
      {text !== '' ? (
        <View style={defaultStyles.row}>
          {edit ? (
            <Pressable
              accessibilityLabel={t('common.edit.label', 'Edit')}
              accessibilityRole="button"
              hitSlop={8}
              onPress={edit}
              style={({ pressed }) => [
                defaultStyles.editButton,
                { opacity: pressed ? 0.5 : 1 },
                styles?.editButton,
              ]}
            >
              <Edit color={colors.textTertiary} size={16} />
            </Pressable>
          ) : null}
          <View
            style={[
              defaultStyles.bubble,
              {
                borderRadius: shapes.userBubble,
                backgroundColor:
                  message?.userMessageBackground ??
                  colors.messageBubbleBgOutgoing,
              },
              styles?.bubble,
            ]}
          >
            <Text
              selectable
              style={[
                defaultStyles.text,
                {
                  color:
                    message?.userMessageText ??
                    colors.messageBubbleTextOutgoing,
                },
                styles?.text,
              ]}
            >
              {text}
            </Text>
          </View>
        </View>
      ) : null}
      {branch ? <AIBranchSwitcher {...branch} /> : null}
    </View>
  );
};

const defaultStyles = StyleSheet.create({
  // One under the other.
  attachments: { alignItems: 'flex-end', gap: 8 },
  bubble: {
    flexShrink: 1,
    maxWidth: 264,
    paddingHorizontal: primitives.spacingSm,
    paddingVertical: primitives.spacingXs,
  },
  container: {
    alignItems: 'flex-end',
    gap: 8,
    paddingStart: 48,
  },
  editButton: { padding: 4 },
  row: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 4,
    maxWidth: '100%',
  },
  text: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: primitives.typographyLineHeightNormal,
    writingDirection: I18nManager.isRTL ? 'rtl' : 'ltr',
  },
});
