import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import type { MediaSize } from '@stream-io/stream-agents/react';
import { useLayoutEffect } from 'react';
import { I18nManager, Image, StyleSheet } from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';

import { useAgentTheme } from '../../theme/context';
import { usePhotoSize } from './photoSize';
import { PHOTO_RADIUS } from './photoStyles';
import { PlayableVideo } from './PlayableVideo';

const DIRECTION = I18nManager.isRTL ? -1 : 1;

export const fitWithin = (
  size: MediaSize | undefined,
  { height, width }: MediaSize,
): MediaSize => {
  if (!size) return { height, width };
  const scale = Math.min(width / size.width, height / size.height);
  return { height: size.height * scale, width: size.width * scale };
};

/** How far the photo shown is zoomed in, and how far it is moved then. */
export type Zoom = {
  readonly scale: SharedValue<number>;
  readonly x: SharedValue<number>;
  readonly y: SharedValue<number>;
};

type ViewerPageProps = {
  readonly area: MediaSize;
  readonly index: number;
  readonly isShown: boolean;
  readonly label: string;
  /** Told the size the photo is shown at, while it is the one shown. */
  readonly onFit: (size: MediaSize) => void;
  readonly pageWidth: number;
  readonly photo: MessageAttachment;
  readonly position: SharedValue<number>;
  readonly zoom: Zoom;
};

export const ViewerPage = ({
  area,
  index,
  isShown,
  label,
  onFit,
  pageWidth,
  photo,
  position,
  zoom,
}: ViewerPageProps) => {
  const { message } = useAgentTheme();
  const { measure, onLoad, size } = usePhotoSize(photo);
  const { height, width } = fitWithin(size, area);
  useLayoutEffect(() => {
    if (isShown) onFit({ height, width });
  }, [height, isShown, onFit, width]);
  const slide = useAnimatedStyle(() => ({
    transform: [
      { translateX: DIRECTION * (index - position.value) * pageWidth },
    ],
  }));
  const zoomed = useAnimatedStyle(() =>
    isShown
      ? {
          transform: [
            { translateX: zoom.x.value },
            { translateY: zoom.y.value },
            { scale: zoom.scale.value },
          ],
        }
      : { transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }] },
  );
  return (
    <Animated.View
      accessibilityElementsHidden={!isShown}
      importantForAccessibility={isShown ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, styles.page, slide]}
    >
      <Animated.View
        style={[{ height, width }, size ? styles.photo : null, zoomed]}
      >
        {photo.kind === 'video' ? (
          <PlayableVideo
            autoplay
            fit="contain"
            isShown={isShown}
            measure={measure}
            onThumbnailLoad={onLoad}
            testID="ai-media-viewer-video"
            video={photo}
          />
        ) : (
          <Image
            accessibilityIgnoresInvertColors
            accessibilityLabel={label}
            accessibilityRole="image"
            accessible
            onLoad={onLoad}
            resizeMode="contain"
            source={{ uri: photo.url }}
            style={[
              StyleSheet.absoluteFill,
              size ? styles.rounded : null,
              message?.mediaViewer?.image,
            ]}
            testID={isShown ? 'ai-media-viewer-photo' : undefined}
          />
        )}
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  page: { alignItems: 'center', justifyContent: 'center' },
  photo: {
    borderRadius: PHOTO_RADIUS,
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.16)',
  },
  rounded: { borderRadius: PHOTO_RADIUS },
});
