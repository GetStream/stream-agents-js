import {
  useStateStore,
  visualizationState,
} from '@stream-io/stream-agents/react';
import type {
  VoiceState,
  VoiceStateValue,
} from '@stream-io/stream-agents/voice';
import { type ComponentType, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated';

import { useAgentTranslation } from '../i18n';
import {
  MicrophoneFillIcon,
  MicrophoneOffFillIcon,
  PhoneDownIcon,
} from '../internal/icons/CallIcons';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { CallTime } from './CallTime';
import { hangUpCall } from './hangUp';
import { useVoiceAudioLevel } from './useVoiceAudioLevel';
import { VoiceIndicator } from './VoiceIndicator';

export type VoiceCallBarProps = {
  /** The call: `VoiceState.forSession(state)`. The bar shows while it is up. */
  readonly voice: VoiceState;
  /**
   * Whether the bar shows while the call is up: false while the call's screen is open. True by
   * default. Keep the bar rendered for it to close smoothly.
   */
  readonly isVisible?: boolean | undefined;
  /** Called as the bar is pressed, to show the call's screen again. */
  readonly onOpenCall: () => void;
  readonly style?: ViewStyle | undefined;
};

const CLOSING_MS = 280;
// The most the bar closes in one frame. Hanging up is when the app has the most to draw, and an
// animation that keeps to the clock would be over by the time a slow phone draws again.
const LONGEST_FRAME_MS = 24;
const FRAME_MS = 16;

const barShown = ({ isActive, isMuted, joinedAt, phase }: VoiceStateValue) => ({
  isActive,
  isMuted,
  joinedAt,
  phase,
});

const BarButton = ({
  background,
  color,
  Icon,
  label,
  onPress,
  selected,
}: {
  readonly background: string;
  readonly color: string;
  readonly Icon: ComponentType<{ color: string; size?: number }>;
  readonly label: string;
  readonly onPress: () => void;
  readonly selected?: boolean;
}) => {
  const { colors, voice } = useAgentTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? {} : { selected }}
      onPress={onPress}
      style={styles.target}
    >
      {({ pressed }) => (
        <View
          style={[
            styles.button,
            { backgroundColor: background },
            voice?.barButton,
          ]}
        >
          {pressed ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.backgroundUtilityPressed },
              ]}
            />
          ) : null}
          <Icon color={color} size={20} />
        </View>
      )}
    </Pressable>
  );
};

type BarContentProps = Omit<VoiceCallBarProps, 'isVisible'> & {
  readonly call: ReturnType<typeof barShown>;
  readonly onHangUp: () => void;
};

const BarContent = ({
  call,
  onHangUp,
  onOpenCall,
  style,
  voice,
}: BarContentProps) => {
  const { t } = useAgentTranslation();
  const { colors, voice: look } = useAgentTheme();
  const { isActive, isMuted, joinedAt, phase } = call;
  const audioLevel = useVoiceAudioLevel(voice, isActive);
  const status = (text: string) => (
    <Text
      numberOfLines={1}
      style={[styles.status, { color: colors.textSecondary }, look?.barStatus]}
    >
      {text}
    </Text>
  );
  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.backgroundCoreSurfaceSubtle },
        look?.bar,
        style,
      ]}
      testID="ai-voice-call-bar"
    >
      <Pressable
        accessibilityHint={t(
          'voice.bar.open.accessibilityHint',
          'Opens the call',
        )}
        accessibilityRole="button"
        onPress={onOpenCall}
        style={({ pressed }) => [styles.call, { opacity: pressed ? 0.7 : 1 }]}
      >
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          pointerEvents="none"
        >
          <VoiceIndicator
            audioLevel={audioLevel}
            label=""
            showStatusLabel={false}
            size={40}
            state={visualizationState(phase)}
          />
        </View>
        <View style={styles.words}>
          <Text
            numberOfLines={1}
            style={[
              styles.title,
              { color: colors.textPrimary },
              look?.barTitle,
            ]}
          >
            {t('voice.bar.title', 'In voice call')}
          </Text>
          {joinedAt === undefined ? (
            status(t('voice.call.connecting.label', 'Connecting...'))
          ) : (
            <CallTime joinedAt={joinedAt}>
              {(duration) =>
                status(
                  isMuted
                    ? t('voice.bar.muted.label', 'Muted · {{ duration }}', {
                        duration,
                      })
                    : duration,
                )
              }
            </CallTime>
          )}
        </View>
      </Pressable>
      <View style={styles.buttons}>
        <BarButton
          background={
            isMuted ? colors.backgroundCoreInverse : colors.buttonSecondaryBg
          }
          color={
            isMuted ? colors.textOnInverse : colors.buttonSecondaryTextOnAccent
          }
          Icon={isMuted ? MicrophoneOffFillIcon : MicrophoneFillIcon}
          label={
            isMuted
              ? t('voice.unmute.accessibilityLabel', 'Unmute microphone')
              : t('voice.mute.accessibilityLabel', 'Mute microphone')
          }
          onPress={() => voice.toggleMute()}
          selected={isMuted}
        />
        <BarButton
          background={colors.buttonDestructiveBg}
          color={colors.buttonDestructiveTextOnAccent}
          Icon={PhoneDownIcon}
          label={t('voice.hangUp.accessibilityLabel', 'Hang up')}
          onPress={onHangUp}
        />
      </View>
    </View>
  );
};

/**
 * The call while the person is in the chat: how long it has lasted, mute and hang up. Pressing it
 * goes back to the call's screen. Show it over the conversation, as `AgentSessionView`'s `TopBar`,
 * while that screen is closed. It closes smoothly, and what is under it moves along.
 *
 * ```tsx
 * // Outside of what renders it, so the bar stays the same one and can close smoothly.
 * const TopBar = () => {
 *   const { isCallOpen, openCall, voice } = useContext(CallContext);
 *   return <VoiceCallBar isVisible={!isCallOpen} onOpenCall={openCall} voice={voice} />;
 * };
 *
 * <AgentSessionView componentFactory={{ TopBar }} state={state} />
 * ```
 */
export const VoiceCallBar = ({
  isVisible = true,
  ...props
}: VoiceCallBarProps) => {
  const now = useStateStore(props.voice.state, barShown);
  const isShown = isVisible && now.isActive;
  const [isRendered, setIsRendered] = useState(isShown);
  const [height, setHeight] = useState(0);
  // What shows as the bar closes, once the call is over.
  const [call, setCall] = useState(now);
  if (isShown && !isRendered) setIsRendered(true);
  if (isShown && call !== now) setCall(now);

  const reduceMotion = useReducedMotion();
  const open = useSharedValue(0);
  const closing = useFrameCallback(({ timeSincePreviousFrame }) => {
    const passed = Math.min(
      timeSincePreviousFrame ?? FRAME_MS,
      LONGEST_FRAME_MS,
    );
    open.value = reduceMotion
      ? 0
      : Math.max(open.value - passed / CLOSING_MS, 0);
    if (open.value === 0) runOnJS(setIsRendered)(false);
  }, false);
  const isOpen = isShown && height > 0;
  useEffect(() => {
    closing.setActive(isRendered && !isShown);
    if (isOpen) open.value = 1;
  }, [closing, isOpen, isRendered, isShown, open]);
  const opening = useAnimatedStyle(() => {
    // Fast at first, so that the tap is answered at once.
    const shown = open.value ** 3;
    return { height: height * shown, opacity: shown };
  });

  // The bar starts closing on the tap, before the chat is drawn again without the call.
  const hangUp = () => {
    closing.setActive(true);
    hangUpCall(props.voice);
  };

  if (!isRendered) return null;
  return (
    <Animated.View
      accessibilityElementsHidden={!isShown}
      importantForAccessibility={isShown ? 'auto' : 'no-hide-descendants'}
      pointerEvents={isShown ? 'auto' : 'none'}
      style={[styles.opening, opening]}
    >
      <View
        onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
        style={styles.measured}
      >
        <BarContent {...props} call={isShown ? now : call} onHangUp={hangUp} />
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: 20,
    height: 40,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 40,
  },
  buttons: { flexDirection: 'row' },
  call: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: primitives.spacingSm,
    minHeight: 48,
  },
  container: {
    alignItems: 'center',
    borderRadius: primitives.radiusXl,
    flexDirection: 'row',
    gap: primitives.spacingSm,
    marginHorizontal: primitives.spacingMd,
    padding: primitives.spacingXxs,
    paddingStart: primitives.spacingSm,
  },
  opening: { overflow: 'hidden' },
  // Keeps its own height however far the bar is open, and comes out from under what is above it.
  measured: { bottom: 0, end: 0, position: 'absolute', start: 0 },
  status: {
    fontSize: primitives.typographyFontSizeXs,
    fontVariant: ['tabular-nums'],
    lineHeight: primitives.typographyLineHeightTight,
  },
  target: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  title: {
    fontSize: primitives.typographyFontSizeSm,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  words: { flex: 1 },
});
