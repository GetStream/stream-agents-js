import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import {
  attachmentDisplayName,
  type MediaSize,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import { useContext, useEffect, useMemo, useState } from 'react';
import {
  I18nManager,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { useAgentTranslation } from '../i18n';
import { useReduceMotion } from '../internal/hooks/useReduceMotion';
import { XmarkIcon } from '../internal/icons/ComposerIcons';
import { mix } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { ViewerActions } from './media/ViewerActions';
import { ViewerPage } from './media/ViewerPage';

const OPEN = { duration: 280, easing: Easing.out(Easing.cubic) };
const CLOSE = { duration: 200, easing: Easing.in(Easing.cubic) };
const SLIDE = { duration: 240, easing: Easing.out(Easing.cubic) };
const OPEN_FROM = 0.92;

const BAR_HEIGHT = 48;

const DIRECTION = I18nManager.isRTL ? -1 : 1;

const RESISTANCE = 0.25;

const FLICK_SECONDS = 0.15;

const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.5;

/** How far down, or how fast, a drag closes the viewer. */
const CLOSE_AFTER = 120;
const CLOSE_SPEED = 900;

/** What a drag does: `undecided` until it has moved, since Android starts one at no distance. */
type Drag = 'close' | 'none' | 'slide' | 'undecided' | 'zoom';

const clamp = (value: number, low: number, high: number) => {
  'worklet';
  return Math.min(high, Math.max(low, value));
};

export type MediaViewerProps = {
  readonly items: readonly MessageAttachment[];
  readonly onClose: () => void;
  /** Which of `items` it opens on: the first by default. */
  readonly startIndex?: number | undefined;
};

/**
 * Photos and videos over the whole screen, one at a time, with the name of the one shown and its
 * place among them. A sideways swipe moves to the next, which slides in beside it; a pinch or a
 * double tap zooms in; a drag down, the close button or the system's back closes it. A video plays
 * as it is shown, unless the system asks for less motion, and a tap pauses it and plays it again.
 */
export const MediaViewer = ({
  items,
  onClose,
  startIndex = 0,
}: MediaViewerProps) => {
  const { t } = useAgentTranslation();
  const { colors, message } = useAgentTheme();
  const styles = message?.mediaViewer;
  const reduceMotion = useReduceMotion();
  const insets = useContext(SafeAreaInsetsContext);
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const top = insets?.top ?? 0;
  const bottom = insets?.bottom ?? 0;
  const count = items.length;

  const [index, setIndex] = useState(startIndex);
  // A double tap on a video pauses it and plays it again.
  const doubleTapZooms = items[index]?.kind !== 'video';
  const shown = useSharedValue(0);
  const position = useSharedValue(startIndex);
  const settled = useSharedValue(startIndex);
  const from = useSharedValue(0);
  const down = useSharedValue(0);
  const drag = useSharedValue<Drag>('none');
  const pinching = useSharedValue(false);
  const fit = useSharedValue<MediaSize>({ height: 0, width: 0 });
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const zoomFrom = useSharedValue({
    focalX: 0,
    focalY: 0,
    scale: 1,
    x: 0,
    y: 0,
  });
  const zoom = useMemo(() => ({ scale, x, y }), [scale, x, y]);

  useEffect(() => {
    shown.value = withTiming(1, OPEN);
  }, [shown]);

  const finish = useStableCallback(onClose);
  const close = useStableCallback(() => {
    shown.value = withTiming(0, CLOSE, (finished) => {
      if (finished) runOnJS(finish)();
    });
  });

  const area = useMemo<MediaSize>(
    () => ({
      height: Math.max(
        0,
        windowHeight - top - bottom - BAR_HEIGHT - 2 * primitives.spacingMd,
      ),
      width: Math.max(0, windowWidth - 2 * primitives.spacingMd),
    }),
    [bottom, top, windowHeight, windowWidth],
  );
  // The gestures measure from the middle of the photos, below the bar.
  const middle = {
    x: windowWidth / 2,
    y: (windowHeight - top - BAR_HEIGHT - bottom) / 2,
  };
  const areaHeight = windowHeight - top - BAR_HEIGHT - bottom;

  const gesture = useMemo(() => {
    const furthest = (at: number) => {
      'worklet';
      return {
        x: Math.max(0, (fit.value.width * at - windowWidth) / 2),
        y: Math.max(0, (fit.value.height * at - areaHeight) / 2),
      };
    };
    const settleZoom = () => {
      'worklet';
      const to = clamp(scale.value, 1, MAX_ZOOM);
      const most = furthest(to);
      const ratio = to / scale.value;
      scale.value = withTiming(to, SLIDE);
      x.value = withTiming(clamp(x.value * ratio, -most.x, most.x), SLIDE);
      y.value = withTiming(clamp(y.value * ratio, -most.y, most.y), SLIDE);
    };
    const pan = Gesture.Pan()
      .withTestId('ai-media-viewer-pan')
      .minDistance(8)
      .onStart(() => {
        drag.value =
          scale.value > 1.01 || pinching.value ? 'zoom' : 'undecided';
      })
      .onChange(({ changeX, changeY, translationX, translationY }) => {
        if (drag.value === 'undecided' && (translationX || translationY)) {
          if (Math.abs(translationX) > Math.abs(translationY)) {
            drag.value = 'slide';
            from.value =
              position.value + (DIRECTION * translationX) / windowWidth;
          } else drag.value = translationY > 0 ? 'close' : 'none';
        }
        if (drag.value === 'zoom') {
          if (pinching.value) return;
          x.value += changeX;
          y.value += changeY;
        } else if (drag.value === 'slide') {
          const to = from.value - (DIRECTION * translationX) / windowWidth;
          const within = clamp(to, 0, count - 1);
          position.value = within + (to - within) * RESISTANCE;
        } else if (drag.value === 'close') {
          down.value = Math.max(0, translationY);
        }
      })
      .onEnd(({ velocityX, velocityY }, success) => {
        if (drag.value === 'zoom') {
          if (!pinching.value) settleZoom();
        } else if (drag.value === 'slide') {
          const speed = (-DIRECTION * velocityX) / windowWidth;
          const landing = success
            ? Math.round(position.value + speed * FLICK_SECONDS)
            : settled.value;
          const to = clamp(
            clamp(landing, settled.value - 1, settled.value + 1),
            0,
            count - 1,
          );
          position.value = withTiming(to, SLIDE);
          if (to !== settled.value) {
            settled.value = to;
            runOnJS(setIndex)(to);
          }
        } else if (drag.value === 'close') {
          if (
            success &&
            (down.value > CLOSE_AFTER ||
              (velocityY > CLOSE_SPEED && down.value > 0))
          ) {
            runOnJS(close)();
          } else down.value = withTiming(0, SLIDE);
        }
        drag.value = 'none';
      });
    const pinch = Gesture.Pinch()
      .withTestId('ai-media-viewer-pinch')
      .onStart(({ focalX, focalY }) => {
        pinching.value = true;
        if (drag.value === 'slide') {
          position.value = withTiming(settled.value, SLIDE);
        }
        down.value = withTiming(0, SLIDE);
        drag.value = 'zoom';
        zoomFrom.value = {
          focalX: focalX - middle.x,
          focalY: focalY - middle.y,
          scale: scale.value,
          x: x.value,
          y: y.value,
        };
      })
      // The point between the fingers stays between them.
      .onUpdate(({ focalX, focalY, scale: by }) => {
        const start = zoomFrom.value;
        const to = clamp(start.scale * by, 0.7, MAX_ZOOM * 1.3);
        const ratio = to / start.scale;
        scale.value = to;
        x.value = focalX - middle.x - (start.focalX - start.x) * ratio;
        y.value = focalY - middle.y - (start.focalY - start.y) * ratio;
      })
      .onFinalize(() => {
        if (!pinching.value) return;
        pinching.value = false;
        settleZoom();
      });
    const doubleTap = Gesture.Tap()
      .withTestId('ai-media-viewer-double-tap')
      .enabled(doubleTapZooms)
      .numberOfTaps(2)
      .onEnd(({ x: tapX, y: tapY }, success) => {
        if (!success) return;
        const to = scale.value > 1.01 ? 1 : DOUBLE_TAP_ZOOM;
        const most = furthest(to);
        const centered = (tap: number, at: number) => (tap - at) * (1 - to);
        scale.value = withTiming(to, SLIDE);
        x.value = withTiming(
          to === 1 ? 0 : clamp(centered(tapX, middle.x), -most.x, most.x),
          SLIDE,
        );
        y.value = withTiming(
          to === 1 ? 0 : clamp(centered(tapY, middle.y), -most.y, most.y),
          SLIDE,
        );
      });
    return Gesture.Simultaneous(pan, pinch, doubleTap);
  }, [
    areaHeight,
    close,
    count,
    doubleTapZooms,
    down,
    drag,
    fit,
    from,
    middle.x,
    middle.y,
    pinching,
    position,
    scale,
    settled,
    windowWidth,
    x,
    y,
    zoomFrom,
  ]);

  const backdrop = useAnimatedStyle(() => ({
    opacity: shown.value * (1 - Math.min(1, down.value / windowHeight)),
  }));
  const bar = useAnimatedStyle(() => ({
    opacity: shown.value * (1 - Math.min(1, down.value / CLOSE_AFTER)),
  }));
  const stage = useAnimatedStyle(() => ({
    opacity: shown.value,
    transform: [
      { translateY: down.value },
      { scale: reduceMotion ? 1 : mix(shown.value, OPEN_FROM, 1) },
    ],
  }));

  const onFit = useStableCallback((size: MediaSize) => {
    fit.value = size;
  });
  const item = items[index];
  if (!item) return null;
  const name = attachmentDisplayName(item, t, item.url);
  const pages = [index - 1, index, index + 1].filter(
    (at) => at >= 0 && at < count,
  );
  const button = {
    backgroundColor: colors.backgroundCoreElevation1,
    borderColor: colors.borderCoreSubtle,
  };

  return (
    <Modal
      animationType="none"
      navigationBarTranslucent
      onRequestClose={close}
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape']}
      transparent
      visible
    >
      <GestureHandlerRootView style={defaultStyles.fill}>
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: colors.backgroundCoreApp },
            styles?.container,
            backdrop,
          ]}
        />
        <Animated.View
          style={[
            defaultStyles.fill,
            { paddingBottom: bottom, paddingTop: top + BAR_HEIGHT },
            stage,
          ]}
          testID="ai-media-viewer"
        >
          <GestureDetector gesture={gesture}>
            <View collapsable={false} style={defaultStyles.fill}>
              {pages.map((at) => {
                const photo = items[at];
                return photo ? (
                  <ViewerPage
                    area={area}
                    index={at}
                    isShown={at === index}
                    key={at}
                    label={attachmentDisplayName(photo, t, photo.url)}
                    onFit={onFit}
                    pageWidth={windowWidth}
                    photo={photo}
                    position={position}
                    zoom={zoom}
                  />
                ) : null;
              })}
            </View>
          </GestureDetector>
        </Animated.View>
        <Animated.View
          pointerEvents="box-none"
          style={[defaultStyles.bar, { top }, bar]}
        >
          <Pressable
            accessibilityLabel={t('common.close.label', 'Close')}
            accessibilityRole="button"
            hitSlop={2}
            onPress={close}
            style={({ pressed }) => [
              defaultStyles.pill,
              defaultStyles.closeButton,
              button,
              { opacity: pressed ? 0.7 : 1 },
              styles?.button,
            ]}
          >
            <XmarkIcon color={colors.buttonSecondaryText} />
          </Pressable>
          <View
            accessible
            style={[
              defaultStyles.pill,
              defaultStyles.title,
              button,
              styles?.title,
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                defaultStyles.name,
                { color: colors.textPrimary },
                styles?.name,
              ]}
            >
              {name}
            </Text>
            {count > 1 ? (
              <Text
                numberOfLines={1}
                style={[
                  defaultStyles.position,
                  { color: colors.textSecondary },
                  styles?.position,
                ]}
              >
                {t(
                  'message.media.position.label',
                  '{{ index }} of {{ count }}',
                  { count, index: index + 1 },
                )}
              </Text>
            ) : null}
          </View>
          <ViewerActions
            name={name}
            photo={item}
            style={[defaultStyles.pill, button, styles?.button]}
          />
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
};

const defaultStyles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    height: BAR_HEIGHT,
    left: 0,
    paddingHorizontal: primitives.spacingMd,
    position: 'absolute',
    right: 0,
  },
  closeButton: { width: 44 },
  fill: { flex: 1 },
  name: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  pill: {
    alignItems: 'center',
    borderRadius: 22,
    borderWidth: 1,
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
    height: 44,
    justifyContent: 'center',
  },
  position: {
    fontSize: primitives.typographyFontSizeXs,
    lineHeight: primitives.typographyLineHeightTight,
  },
  title: { flex: 1, paddingHorizontal: primitives.spacingMd },
});
