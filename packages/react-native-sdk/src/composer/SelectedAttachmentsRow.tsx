import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import {
  ExclamationMarkIcon,
  RetryIcon,
  XmarkSmallIcon,
} from '../internal/icons/ComposerIcons';
import { POP_IN, POP_OUT, SETTLE } from '../internal/motion';
import { Shimmer } from '../internal/Shimmer';
import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ComposerSpinner } from './DictationView';
import { isPhoto } from './files';
import type { ComposerAttachment } from './MessageComposerState';
import { SelectedFile } from './SelectedFile';

const THUMBNAIL = 72;

export type SelectedAttachmentsRowProps = {
  readonly attachments: readonly ComposerAttachment[];
  readonly onRemove: (id: string) => void;
  /** Reads one that failed again, or picks again one that is no longer there to read. */
  readonly onRetry?: ((id: string) => void) | undefined;
};

/**
 * The photos picked for the next question as thumbnails, and any other file with its type, name
 * and size, in a row that scrolls sideways when they don't fit. Each says so itself while it is
 * read or when it can't be sent, and has a control on its corner that removes it. A photo that
 * failed is tapped to try it again.
 */
export const SelectedAttachmentsRow = ({
  attachments,
  onRemove,
  onRetry,
}: SelectedAttachmentsRowProps) => {
  const { t } = useAgentTranslation();
  const {
    colors: {
      accentError,
      backgroundCoreApp,
      backgroundCoreOverlayLight,
      backgroundCoreSurfaceDefault,
      badgeBgError,
      badgeBorder,
      borderCoreSubtle,
      controlRemoveControlBorder,
      textOnAccent,
    },
    composer: {
      attachmentImage,
      attachmentRemoveButton,
      attachments: attachmentsStyle,
      removeControlBackground,
      removeControlBorder,
      removeControlIcon,
    },
  } = useAgentTheme();

  if (!attachments.length) {
    return null;
  }

  const photos = attachments.filter(isPhoto);

  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      style={[styles.strip, attachmentsStyle]}
      testID="ai-composer-attachments"
    >
      {attachments.map((attachment) => {
        const name =
          attachment.name ||
          (isPhoto(attachment)
            ? t('message.attachment.image.label', 'Image')
            : t(
                'composer.attachment.unknownFileName.label',
                'Unknown file name',
              ));
        const position = photos.indexOf(attachment) + 1;
        const total = photos.length;
        const { status } = attachment;
        const canRetry =
          onRetry !== undefined &&
          (status === 'failed' || status === 'expired');
        const label =
          status === 'loading'
            ? t(
                'composer.photo.loading.accessibilityLabel',
                'Loading photo {{ position }} of {{ total }}',
                { position, total },
              )
            : status
              ? t(
                  'composer.photo.failed.accessibilityLabel',
                  'Photo {{ position }} of {{ total }} failed to load',
                  { position, total },
                )
              : t(
                  'composer.photo.accessibilityLabel',
                  'Photo {{ position }} of {{ total }}',
                  { position, total },
                );
        return (
          <Animated.View
            entering={POP_IN}
            exiting={POP_OUT}
            key={attachment.id}
            layout={SETTLE}
            style={styles.slot}
          >
            {isPhoto(attachment) ? (
              <View
                style={styles.thumbnail}
                testID={`ai-composer-attachment-${status ?? 'ready'}`}
              >
                {status === 'loading' ? (
                  <>
                    <Shimmer
                      style={[
                        styles.image,
                        {
                          backgroundColor: backgroundCoreSurfaceDefault,
                          borderColor: borderCoreSubtle,
                        },
                      ]}
                    />
                    <View
                      style={[
                        styles.spinner,
                        { backgroundColor: backgroundCoreApp },
                      ]}
                    >
                      <ComposerSpinner size={16} />
                    </View>
                  </>
                ) : (
                  <Image
                    source={{ uri: attachment.uri }}
                    style={[styles.image, attachmentImage]}
                  />
                )}
                {status === 'failed' || status === 'expired' ? (
                  <View
                    style={[
                      styles.overlay,
                      { backgroundColor: backgroundCoreOverlayLight },
                    ]}
                  />
                ) : null}
                {status === 'failed' ? (
                  <View
                    style={[
                      styles.retryBadge,
                      {
                        backgroundColor: accentError,
                        borderColor: controlRemoveControlBorder,
                      },
                    ]}
                  >
                    <RetryIcon color={textOnAccent} />
                  </View>
                ) : status === 'expired' ? (
                  <View
                    style={[
                      styles.errorBadge,
                      {
                        backgroundColor: badgeBgError,
                        borderColor: badgeBorder,
                      },
                    ]}
                  >
                    <ExclamationMarkIcon color={textOnAccent} />
                  </View>
                ) : null}
                {canRetry ? (
                  <Pressable
                    accessibilityHint={
                      status === 'expired'
                        ? t('composer.photos.chooseAgain.label', 'Choose again')
                        : t('common.retry.label', 'Retry')
                    }
                    accessibilityLabel={label}
                    accessibilityRole="button"
                    onPress={() => onRetry(attachment.id)}
                    style={StyleSheet.absoluteFill}
                  />
                ) : (
                  <View
                    accessibilityLabel={label}
                    accessibilityRole="image"
                    accessible
                    style={StyleSheet.absoluteFill}
                  />
                )}
              </View>
            ) : (
              <SelectedFile
                attachment={attachment}
                name={name}
                onRetry={onRetry && (() => onRetry(attachment.id))}
              />
            )}
            <Pressable
              accessibilityLabel={
                isPhoto(attachment)
                  ? t(
                      'composer.photo.remove.accessibilityLabel',
                      'Remove photo {{ position }} of {{ total }}',
                      { position, total },
                    )
                  : t(
                      'composer.attachment.remove.accessibilityLabel',
                      'Remove {{ name }}',
                      { name },
                    )
              }
              accessibilityRole="button"
              onPress={() => onRemove(attachment.id)}
              style={({ pressed }) => [
                styles.removeTarget,
                isPhoto(attachment) && canRetry && styles.removeTargetOverRetry,
                { opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <View
                style={[
                  styles.removeControl,
                  {
                    backgroundColor: removeControlBackground,
                    borderColor: removeControlBorder,
                  },
                  attachmentRemoveButton,
                ]}
              >
                <XmarkSmallIcon color={removeControlIcon ?? '#FFFFFF'} />
              </View>
            </Pressable>
          </Animated.View>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  errorBadge: {
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 2,
    bottom: 6,
    height: 16,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'absolute',
    start: 6,
    width: 16,
  },
  image: {
    borderRadius: primitives.radiusLg,
    borderWidth: 1,
    height: THUMBNAIL,
    width: THUMBNAIL,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: primitives.radiusLg,
  },
  removeControl: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 2,
    height: 20,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 20,
  },
  removeTarget: {
    alignItems: 'flex-end',
    end: 0,
    height: 48,
    position: 'absolute',
    top: 0,
    width: 48,
  },
  // Ends above the badge in the middle of the photo, or a tap on it removes the photo.
  removeTargetOverRetry: { height: 26 },
  retryBadge: {
    alignItems: 'center',
    alignSelf: 'center',
    borderRadius: 12,
    borderWidth: 2,
    height: 24,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'absolute',
    top: (THUMBNAIL - 24) / 2,
    width: 24,
  },
  slot: { padding: primitives.spacingXxs },
  spinner: {
    alignItems: 'center',
    borderRadius: 8,
    bottom: 5,
    height: 16,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'absolute',
    start: 5,
    width: 16,
  },
  strip: { flexGrow: 0 },
  thumbnail: { height: THUMBNAIL, width: THUMBNAIL },
});
