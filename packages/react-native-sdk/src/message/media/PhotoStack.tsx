import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { formatMediaDuration } from '@stream-io/stream-agents/react';
import { useMemo, useState } from 'react';
import {
  type AccessibilityActionEvent,
  AccessibilityInfo,
  I18nManager,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { useAIIcons } from '../../icons';
import { useAgentTranslation } from '../../i18n';
import { useReduceMotion } from '../../internal/hooks/useReduceMotion';
import { FOLD_SPRING } from '../../internal/motion';
import { primitives } from '../../internal/tokens';
import { useAgentTheme } from '../../theme/context';
import { Hairline, Photo } from './Photo';
import { PHOTO_RADIUS, usePhotoCard } from './photoStyles';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  layoutOf,
  MAX_CARDS,
  photoAt,
  placeOf,
} from './stackLayout';
import { BlankCard, DurationBadge, PlayIndicator } from './VideoOverlays';

const SWIPE_SLOP = 10;

/** How much of a drag past either end the front card takes. */
const RESISTANCE = 0.25;

const FLICK_SECONDS = 0.15;

const RIPPLE = {};

/** Room around a card for its shadow. */
const SHADOW_ROOM = 16;

const DIRECTION = I18nManager.isRTL ? -1 : 1;

/** A video's thumbnail, else a plain card; only the front card says that it plays, and its length. */
const VideoCard = ({
  isFront,
  video,
}: {
  isFront: boolean;
  video: MessageAttachment;
}) => {
  const { duration, thumbnailUrl } = video;
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      {thumbnailUrl && !thumbnailFailed ? (
        <Photo onError={() => setThumbnailFailed(true)} uri={thumbnailUrl} />
      ) : (
        <>
          <BlankCard />
          <Hairline />
        </>
      )}
      {isFront ? (
        <>
          <PlayIndicator playing={false} />
          <DurationBadge seconds={duration} />
        </>
      ) : null}
    </View>
  );
};

type PhotoCardProps = {
  readonly card: number;
  readonly count: number;
  readonly isFront: boolean;
  readonly photo: MessageAttachment;
  readonly position: SharedValue<number>;
  readonly reduceMotion: boolean;
};

const PhotoCard = ({
  card,
  count,
  isFront,
  photo,
  position,
  reduceMotion,
}: PhotoCardProps) => {
  const cardStyle = usePhotoCard();
  const { front, slots } = layoutOf(count);
  const place = useAnimatedStyle(() => {
    // Only the first card follows a drag back past the start.
    const from = card === 0 ? position.value : Math.max(0, position.value);
    const depth = card - from;
    const before = card === 0 && depth > 0;
    const { opacity, turn, x, y } = placeOf(
      before ? -depth : depth,
      slots,
      reduceMotion,
    );
    const side = before ? -DIRECTION : DIRECTION;
    return {
      opacity,
      transform: [
        { translateX: side * x },
        { translateY: y },
        { rotate: `${side * turn}deg` },
      ],
    };
  });
  return (
    <Animated.View
      renderToHardwareTextureAndroid
      style={[
        styles.movingCard,
        { start: front.start - SHADOW_ROOM, top: front.top - SHADOW_ROOM },
        place,
      ]}
    >
      <View style={[styles.photo, cardStyle]}>
        {photo.kind === 'video' ? (
          <VideoCard isFront={isFront} video={photo} />
        ) : (
          <Photo uri={photo.url} />
        )}
      </View>
    </Animated.View>
  );
};

export type PhotoStackProps = {
  readonly onOpen: (index: number) => void;
  readonly photos: readonly MessageAttachment[];
};

/**
 * Two or more photos and videos as a stack of cards over a label that counts them, up to three showing. The
 * front card follows a sideways swipe away while the next one comes forward, and back in the other
 * way; the stack doesn't go round. A tap opens the one in front.
 */
export const PhotoStack = ({ onOpen, photos }: PhotoStackProps) => {
  const { t } = useAgentTranslation();
  const { colors, message } = useAgentTheme();
  const { Image: ImageIcon } = useAIIcons();
  const reduceMotion = useReduceMotion();
  const count = photos.length;
  const { front, height, width } = layoutOf(count);

  const [index, setIndex] = useState(0);
  // The cards that come in from either side are only there once the stack is touched.
  const [touched, setTouched] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const position = useSharedValue(0);
  const settled = useSharedValue(0);
  const from = useSharedValue(0);

  const swipe = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('ai-photo-stack-swipe')
        .activeOffsetX([-SWIPE_SLOP, SWIPE_SLOP])
        .failOffsetY([-SWIPE_SLOP, SWIPE_SLOP])
        .onBegin(() => {
          runOnJS(setTouched)(true);
        })
        .onStart(({ translationX }) => {
          from.value = position.value + (DIRECTION * translationX) / CARD_WIDTH;
          runOnJS(setSwiping)(true);
        })
        .onUpdate(({ translationX }) => {
          const to = from.value - (DIRECTION * translationX) / CARD_WIDTH;
          const near = Math.min(
            settled.value + 1,
            Math.max(settled.value - 1, to),
          );
          const within = Math.min(count - 1, Math.max(0, near));
          position.value = within + (near - within) * RESISTANCE;
        })
        .onEnd(({ velocityX }, success) => {
          const speed = (-DIRECTION * velocityX) / CARD_WIDTH;
          const landing = success
            ? Math.round(position.value + speed * FLICK_SECONDS)
            : settled.value;
          const to = Math.min(
            Math.min(count - 1, settled.value + 1),
            Math.max(Math.max(0, settled.value - 1), landing),
          );
          settled.value = to;
          position.value = withSpring(to, { ...FOLD_SPRING, velocity: speed });
          runOnJS(setIndex)(to);
        })
        .onFinalize(() => {
          runOnJS(setSwiping)(false);
        }),
    [count, from, position, settled],
  );

  const place = t(
    'message.media.position.label',
    '{{ index }} of {{ count }}',
    { count, index: index + 1 },
  );
  const isVideo = (at: number) => photos[at]?.kind === 'video';
  const total = photos.some(({ kind }) => kind === 'video')
    ? t('message.media.itemCount.label', {
        count,
        defaultValue_one: '{{ count }} item',
        defaultValue_other: '{{ count }} items',
      })
    : t('message.media.imageCount.label', {
        count,
        defaultValue_one: '{{ count }} image',
        defaultValue_other: '{{ count }} images',
      });
  const placeSpoken = (at: number) => {
    if (!isVideo(at)) {
      return t(
        'message.media.imageTile.accessibilityLabel',
        'Image {{ index }} of {{ count }}',
        { count, index: at + 1 },
      );
    }
    const duration = photos[at]?.duration;
    return duration === undefined
      ? t(
          'message.media.videoTile.accessibilityLabel',
          'Video {{ index }} of {{ count }}',
          { count, index: at + 1 },
        )
      : t(
          'message.media.videoPosition.accessibilityLabel',
          'Video, {{ duration }}, {{ index }} of {{ count }}',
          { count, duration: formatMediaDuration(duration), index: at + 1 },
        );
  };

  const moveTo = (to: number) => {
    if (to < 0 || to >= count) return;
    setTouched(true);
    setIndex(to);
    settled.value = to;
    position.value = withSpring(to, FOLD_SPRING);
    if (Platform.OS === 'android') {
      AccessibilityInfo.announceForAccessibility(placeSpoken(to));
    }
  };
  const onAccessibilityAction = ({
    nativeEvent: { actionName },
  }: AccessibilityActionEvent) => {
    if (actionName === 'activate') onOpen(index);
    else if (actionName === 'increment' || actionName === 'next') {
      moveTo(index + 1);
    } else if (actionName === 'decrement' || actionName === 'previous') {
      moveTo(index - 1);
    }
  };
  // VoiceOver moves through an adjustable element; TalkBack is given actions by name.
  const accessibilityActions =
    Platform.OS === 'ios'
      ? [{ name: 'activate' }, { name: 'increment' }, { name: 'decrement' }]
      : [
          ...(index < count - 1
            ? [
                {
                  label: t('message.media.nextImage.label', 'Next image'),
                  name: 'next',
                },
              ]
            : []),
          ...(index > 0
            ? [
                {
                  label: t(
                    'message.media.previousImage.label',
                    'Previous image',
                  ),
                  name: 'previous',
                },
              ]
            : []),
        ];

  const behind = Math.min(count, MAX_CARDS) - 1;
  const first = touched ? Math.max(0, index - 1) : index;
  const last = Math.min(count - 1 + behind, index + behind + (touched ? 1 : 0));
  const cards = Array.from({ length: last - first + 1 }, (_, at) => last - at);

  return (
    <View style={styles.container} testID="ai-photo-stack">
      <GestureDetector gesture={swipe}>
        <View collapsable={false} style={styles.row}>
          <View style={{ height, width }}>
            {cards.map((card) => {
              const photo = photos[photoAt(card, count)];
              return photo ? (
                <PhotoCard
                  card={card}
                  count={count}
                  isFront={card === index}
                  key={card}
                  photo={photo}
                  position={position}
                  reduceMotion={reduceMotion}
                />
              ) : null;
            })}
            <View style={[styles.card, styles.press, front]}>
              <Pressable
                accessibilityActions={accessibilityActions}
                accessibilityLabel={
                  index > 0 || touched || isVideo(index)
                    ? placeSpoken(index)
                    : total
                }
                accessibilityRole={
                  Platform.OS === 'ios' ? 'adjustable' : 'imagebutton'
                }
                android_ripple={RIPPLE}
                onAccessibilityAction={onAccessibilityAction}
                onPress={() => onOpen(index)}
                style={StyleSheet.absoluteFill}
                testID="ai-photo-stack-front"
              />
            </View>
          </View>
        </View>
      </GestureDetector>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.count}
      >
        <ImageIcon color={colors.textSecondary} size={16} />
        <Text
          style={[
            styles.countText,
            { color: colors.textSecondary },
            message?.media?.count,
          ]}
        >
          {swiping || index > 0 ? place : total}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    height: CARD_HEIGHT,
    position: 'absolute',
    width: CARD_WIDTH,
  },
  container: {
    alignItems: 'flex-end',
    alignSelf: 'stretch',
    gap: primitives.spacingSm,
  },
  count: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXxs,
  },
  countText: {
    fontSize: primitives.typographyFontSizeXs,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightTight,
  },
  movingCard: { padding: SHADOW_ROOM, position: 'absolute' },
  photo: { height: CARD_HEIGHT, width: CARD_WIDTH },
  press: { borderRadius: PHOTO_RADIUS, overflow: 'hidden' },
  // As wide as the message's row, so a swipe can start beside the cards too.
  row: { alignItems: 'flex-end', alignSelf: 'stretch' },
});
