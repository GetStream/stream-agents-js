import { type ReactNode, useRef, useState } from 'react';
import {
  I18nManager,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

const DialogButton = ({
  kind,
  label,
  onPress,
}: {
  readonly kind: 'destructive' | 'primary' | 'secondary';
  readonly label: string;
  readonly onPress: () => void;
}) => {
  const { colors, history } = useAgentTheme();
  const look = {
    destructive: {
      box: { backgroundColor: colors.buttonDestructiveBg },
      text: colors.buttonDestructiveTextOnAccent,
    },
    primary: {
      box: { backgroundColor: colors.buttonPrimaryBg },
      text: colors.buttonPrimaryTextOnAccent,
    },
    secondary: {
      box: { borderColor: colors.buttonSecondaryBorder, borderWidth: 1 },
      text: colors.buttonSecondaryText,
    },
  }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        look.box,
        { opacity: pressed ? 0.7 : 1 },
        history?.dialogButton,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          { color: look.text },
          history?.dialogButtonText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
};

/** A question over the whole screen. A press around it is a no. */
const Dialog = ({
  actions,
  children,
  onCancel,
  title,
}: {
  readonly actions: ReactNode;
  readonly children: ReactNode;
  readonly onCancel: () => void;
  readonly title: string;
}) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.screen, { backgroundColor: colors.backgroundCoreScrim }]}
    >
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={onCancel}
        style={StyleSheet.absoluteFill}
        testID="ai-history-dialog-backdrop"
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.dialog,
          { backgroundColor: colors.backgroundCoreElevation1 },
          history?.dialog,
        ]}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          style={styles.scroller}
        >
          <View style={styles.words}>
            <Text
              accessibilityRole="header"
              style={[
                styles.title,
                { color: colors.textPrimary },
                history?.dialogTitle,
              ]}
            >
              {title}
            </Text>
            {children}
          </View>
          <View style={styles.actions}>
            {actions}
            <DialogButton
              kind="secondary"
              label={t('common.cancel.label', 'Cancel')}
              onPress={onCancel}
            />
          </View>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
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
    <Dialog
      actions={
        <DialogButton
          kind="primary"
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
    </Dialog>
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
    <Dialog
      actions={
        <DialogButton
          kind="destructive"
          label={t('history.row.delete.label', 'Delete')}
          onPress={onDelete}
        />
      }
      onCancel={onCancel}
      title={t('history.delete.title', 'Delete conversation?')}
    >
      <Text
        style={[
          styles.description,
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
    </Dialog>
  );
};

const styles = StyleSheet.create({
  actions: { gap: primitives.spacingXs },
  button: {
    alignItems: 'center',
    borderRadius: 24,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: primitives.spacingMd,
  },
  buttonText: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  content: { gap: 32, padding: primitives.spacingXl, paddingTop: 32 },
  description: {
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  dialog: {
    borderRadius: 32,
    flexShrink: 1,
    maxWidth: '100%',
    overflow: 'hidden',
    width: 306,
  },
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
  screen: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: primitives.spacingMd,
  },
  scroller: { flexGrow: 0 },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
    textAlign: 'center',
  },
  words: { gap: primitives.spacingXs },
});
