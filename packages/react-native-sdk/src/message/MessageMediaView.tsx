import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import {
  attachmentDisplayName,
  fitMedia,
  type MessageMediaParams,
} from '@stream-io/stream-agents/react';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { Photo } from './media/Photo';
import { usePhotoSize } from './media/photoSize';
import { PHOTO_RADIUS, usePhotoCard } from './media/photoStyles';
import { PhotoStack } from './media/PhotoStack';
import { MediaViewer } from './MediaViewer';

export type MessageMediaViewProps = MessageMediaParams;

const MAX_WIDTH = 280;
const MAX_HEIGHT = 320;

/** The most of its column a photo takes. */
const COLUMN_SHARE = 0.8;

const SinglePhoto = ({
  onOpen,
  photo,
}: {
  onOpen: () => void;
  photo: MessageAttachment;
}) => {
  const { t } = useAgentTranslation();
  const cardStyle = usePhotoCard();
  const { width: windowWidth } = useWindowDimensions();
  const { onLoad, size } = usePhotoSize(photo);
  const column = windowWidth - 2 * primitives.spacingMd;
  const box = fitMedia(size, {
    maxHeight: MAX_HEIGHT,
    maxWidth: Math.min(MAX_WIDTH, COLUMN_SHARE * column),
  });
  return (
    <View style={[box, cardStyle]}>
      <Photo onLoad={onLoad} uri={photo.url} />
      <View style={[StyleSheet.absoluteFill, styles.press]}>
        <Pressable
          accessibilityLabel={attachmentDisplayName(photo, t, photo.url)}
          accessibilityRole="imagebutton"
          android_ripple={RIPPLE}
          onPress={onOpen}
          style={StyleSheet.absoluteFill}
          testID="ai-message-photo"
        />
      </View>
    </View>
  );
};

const RIPPLE = {};

/**
 * The photos of a message, above its text: one alone at its own aspect ratio, several as a stack
 * of cards to swipe through. A tap opens them over the whole screen, on the photo tapped.
 */
export const MessageMediaView = ({ attachments }: MessageMediaViewProps) => {
  const { message } = useAgentTheme();
  const [viewing, setViewing] = useState<number>();
  const first = attachments[0];
  if (!first) return null;
  return (
    <View style={[styles.container, message?.media?.container]}>
      {attachments.length > 1 ? (
        <PhotoStack onOpen={setViewing} photos={attachments} />
      ) : (
        <SinglePhoto onOpen={() => setViewing(0)} photo={first} />
      )}
      {viewing !== undefined ? (
        <MediaViewer
          items={attachments}
          onClose={() => setViewing(undefined)}
          startIndex={viewing}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignItems: 'flex-end', alignSelf: 'stretch' },
  press: { borderRadius: PHOTO_RADIUS, overflow: 'hidden' },
});
