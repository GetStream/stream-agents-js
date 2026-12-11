import { isImageAttachment } from '@stream-io/stream-agents/react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { XmarkSmallIcon } from '../internal/icons/ComposerIcons';
import { POP_IN, POP_OUT, SETTLE } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { AIMessageAttachmentView } from '../message/AIMessageAttachmentView';
import { useAgentStrings } from '../strings';
import { useAgentTheme } from '../theme';
import type { ComposerAttachment } from './MessageComposerState';

const THUMBNAIL = 72;

// An attachment without a type is a photo, as the pickers give them.
const isImage = (attachment: ComposerAttachment) =>
  isImageAttachment(attachment.mimeType);

export type SelectedAttachmentsRowProps = {
  readonly attachments: readonly ComposerAttachment[];
  readonly onRemove: (id: string) => void;
};

/**
 * The photos picked for the next question as thumbnails, in a row that scrolls sideways when
 * they don't fit, and any other file with its name, type and size. Each has a control on its
 * corner that removes it.
 */
export const SelectedAttachmentsRow = ({
  attachments,
  onRemove,
}: SelectedAttachmentsRowProps) => {
  const strings = useAgentStrings();
  const {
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
          (isImage(attachment) ? strings.image : strings.unknownFileName);
        return (
          <Animated.View
            entering={POP_IN}
            exiting={POP_OUT}
            key={attachment.id}
            layout={SETTLE}
            style={styles.slot}
          >
            {isImage(attachment) ? (
              <Image
                accessibilityLabel={name}
                source={{ uri: attachment.uri }}
                style={[styles.image, attachmentImage]}
              />
            ) : (
              // Anything else, such as a video, can't show in an `Image`, so it shows as a file.
              <View style={styles.file}>
                <AIMessageAttachmentView
                  attachment={{
                    extraData: {},
                    kind: 'file',
                    mimeType: attachment.mimeType,
                    name: attachment.name,
                    size: attachment.size,
                    url: attachment.uri,
                  }}
                  role="user"
                />
              </View>
            )}
            <Pressable
              accessibilityLabel={strings.removeAttachment(name)}
              accessibilityRole="button"
              onPress={() => onRemove(attachment.id)}
              style={({ pressed }) => [
                styles.removeTarget,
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
  file: {
    height: THUMBNAIL,
    justifyContent: 'center',
    width: 220,
  },
  image: {
    borderColor: 'rgba(26, 27, 37, 0.1)',
    borderRadius: primitives.radiusLg,
    borderWidth: 1,
    height: THUMBNAIL,
    width: THUMBNAIL,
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
  slot: { padding: primitives.spacingXxs },
  strip: { flexGrow: 0 },
});
