import { formatFileSize } from '@stream-io/stream-agents/react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  ExclamationCircleIcon,
  ExclamationTriangleFillIcon,
  UnsupportedFileIcon,
} from '../internal/icons/ComposerIcons';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ComposerSpinner } from './DictationView';
import { FileTypeIcon } from './FileTypeIcon';
import type { ComposerAttachment } from './MessageComposerState';

/** A file picked for the next question: its type, name and size, or why it can't be sent. */
export const SelectedFile = ({
  attachment: { refusal, size, status },
  name,
  onRetry,
}: {
  readonly attachment: ComposerAttachment;
  readonly name: string;
  /** Reads it again, where that may work. */
  readonly onRetry?: (() => void) | undefined;
}) => {
  const { t } = useAgentTranslation();
  const {
    colors: {
      accentError,
      backgroundCoreElevation2,
      borderCoreDefault,
      textLink,
      textPrimary,
      textSecondary,
    },
    composer: { attachmentFile, attachmentFileDetails, attachmentFileName },
  } = useAgentTheme();
  const card = [
    styles.card,
    {
      backgroundColor: backgroundCoreElevation2,
      borderColor: borderCoreDefault,
    },
    attachmentFile,
  ];
  const nameStyle = [styles.name, { color: textPrimary }, attachmentFileName];
  const detailsStyle = [
    styles.details,
    { color: textSecondary },
    attachmentFileDetails,
  ];

  if (refusal === 'kind') {
    return (
      <View
        accessible
        style={[card, styles.unsupported]}
        testID="ai-composer-file-unsupported"
      >
        <UnsupportedFileIcon color={textPrimary} />
        <Text numberOfLines={1} style={[nameStyle, styles.text]}>
          {t('composer.file.unsupported.error', 'Unsupported attachment')}
        </Text>
      </View>
    );
  }

  const failed = status === 'failed' || status === 'expired';
  return (
    <View
      style={card}
      testID={`ai-composer-file-${refusal ? 'too-large' : (status ?? 'ready')}`}
    >
      <FileTypeIcon name={name} />
      <View style={styles.text}>
        <View accessible style={styles.lines}>
          <Text ellipsizeMode="middle" numberOfLines={1} style={nameStyle}>
            {name}
          </Text>
          <View style={styles.row}>
            {refusal ? (
              <>
                <ExclamationCircleIcon color={accentError} size={16} />
                <Text style={[detailsStyle, { color: accentError }]}>
                  {t('composer.file.tooLarge.error', 'File too large')}
                </Text>
              </>
            ) : failed ? (
              <>
                <ExclamationTriangleFillIcon color={accentError} size={16} />
                <Text style={detailsStyle}>
                  {t('composer.file.failed.error', "Couldn't be added")}
                </Text>
              </>
            ) : (
              <>
                {status === 'loading' ? <ComposerSpinner size={16} /> : null}
                <Text style={detailsStyle}>
                  {size === undefined
                    ? t('message.attachment.file.label', 'File')
                    : formatFileSize(size)}
                </Text>
              </>
            )}
          </View>
        </View>
        {failed && !refusal && onRetry ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={{ bottom: 14, left: 8, right: 8, top: 4 }}
            onPress={onRetry}
            style={({ pressed }) => [
              styles.retry,
              { opacity: pressed ? 0.6 : 1 },
            ]}
            testID="ai-composer-file-retry"
          >
            <Text style={[detailsStyle, { color: textLink }]}>
              {t('common.retry.label', 'Retry')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    borderRadius: primitives.radiusLg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: primitives.spacingSm,
    minHeight: 72,
    paddingEnd: primitives.spacingSm,
    paddingStart: primitives.spacingMd,
    paddingVertical: primitives.spacingMd - 1,
    width: 260,
  },
  details: { fontSize: primitives.typographyFontSizeXs, lineHeight: 16 },
  lines: { gap: primitives.spacingXxs },
  name: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: 16,
  },
  retry: { alignSelf: 'flex-start', marginTop: 2 },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXxs,
  },
  text: { flex: 1 },
  unsupported: { gap: primitives.spacingXs },
});
