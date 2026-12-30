import { type ComponentProps, useRef, useState } from 'react';
import { I18nManager, StyleSheet, Text, TextInput } from 'react-native';

import { useAgentTranslation } from '../i18n';
import { Dialog, DialogButton, dialogDescription } from '../internal/Dialog';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

/** A dialog of the history's, with a Cancel button. */
const HistoryDialog = (
  props: Pick<
    ComponentProps<typeof Dialog>,
    'actions' | 'children' | 'onCancel' | 'title'
  >,
) => {
  const { t } = useAgentTranslation();
  const { history } = useAgentTheme();
  return (
    <Dialog
      {...props}
      backdropTestID="ai-history-dialog-backdrop"
      cancelLabel={t('common.cancel.label', 'Cancel')}
      look={history}
    />
  );
};

/** Asks for a conversation's title. An empty one, or the one it has, saves nothing. */
export const RenameDialog = ({
  onDone,
  title: given,
}: {
  /** Called with the title to save, or undefined for none. */
  readonly onDone: (title: string | undefined) => void;
  readonly title: string | undefined;
}) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  // As it was when the dialog opened: a title that comes meanwhile is not what is being edited.
  const [before] = useState(given ?? '');
  const [title, setTitle] = useState(before);
  // The keyboard's done can come before the last letter, or a correction, has rendered.
  const latest = useRef(before);
  const change = (text: string) => {
    latest.current = text;
    setTitle(text);
  };
  const save = () => {
    const typed = latest.current.trim();
    onDone(typed && typed !== before.trim() ? typed : undefined);
  };
  return (
    <HistoryDialog
      actions={
        <DialogButton
          kind="primary"
          look={history}
          label={t('history.rename.save.label', 'Save')}
          onPress={save}
        />
      }
      onCancel={() => onDone(undefined)}
      title={t('history.rename.title', 'Rename conversation')}
    >
      <TextInput
        accessibilityLabel={t('history.rename.label', 'Conversation title')}
        autoFocus
        onChangeText={change}
        onSubmitEditing={save}
        placeholder={
          before ? undefined : t('history.untitled.label', 'New conversation')
        }
        placeholderTextColor={colors.inputTextPlaceholder}
        returnKeyType="done"
        selectionColor={colors.systemCaret}
        style={[
          styles.input,
          {
            borderColor: colors.borderUtilityActive,
            color: colors.textPrimary,
          },
          history?.dialogInput,
        ]}
        value={title}
      />
    </HistoryDialog>
  );
};

/** Asks before a conversation is deleted for good. */
export const DeleteDialog = ({
  onCancel,
  onDelete,
  title,
}: {
  readonly onCancel: () => void;
  readonly onDelete: () => void;
  readonly title: string | undefined;
}) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  return (
    <HistoryDialog
      actions={
        <DialogButton
          kind="destructive"
          look={history}
          label={t('history.row.delete.label', 'Delete')}
          onPress={onDelete}
        />
      }
      onCancel={onCancel}
      title={t('history.delete.title', 'Delete conversation?')}
    >
      <Text
        style={[
          dialogDescription,
          { color: colors.textSecondary },
          history?.dialogDescription,
        ]}
      >
        {t(
          'history.delete.description',
          "'{{ title }}' will be deleted for good.",
          { title: title ?? t('history.untitled.label', 'New conversation') },
        )}
      </Text>
    </HistoryDialog>
  );
};

const styles = StyleSheet.create({
  input: {
    alignSelf: 'stretch',
    borderRadius: primitives.radiusXl,
    borderWidth: 1,
    fontSize: primitives.typographyFontSizeMd,
    marginTop: primitives.spacingMd,
    minHeight: 48,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingSm,
    textAlign: I18nManager.isRTL ? 'right' : 'left',
  },
});
