import {
  phaseLabel,
  shownOf,
  troubleOf,
  useAutoStartOnce,
  useStateStore,
  useVoiceViewFactory,
  visualizationState,
  type VoiceVisual,
} from '@stream-io/stream-agents/react';
import type { VoiceState } from '@stream-io/stream-agents/voice';
import React, {
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { type SharedValue, useSharedValue } from 'react-native-reanimated';

import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import {
  ToolCallsPanel,
  type ToolCallsPanelProps,
} from '../tools/ToolCallsPanel';
import { requestMicrophone } from './callAudio';
import { VoiceCameraPreview } from './VoiceCameraPreview';
import { VoiceCaptions, type VoiceCaptionsProps } from './VoiceCaptions';
import { VoiceControls, type VoiceControlsProps } from './VoiceControls';
import { VoiceIndicator, type VoiceIndicatorProps } from './VoiceIndicator';
import {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './VoiceToolApprovalCard';

/**
 * The views of a `VoiceView`, one per slot: the counterpart of iOS's `VoiceViewFactory`. Pass the
 * slots to change as `viewFactory`; the rest are `DefaultVoiceViewFactory`'s.
 */
export type VoiceViewFactory = {
  readonly TopBar: ComponentType;
  readonly Indicator: ComponentType<VoiceIndicatorProps>;
  /** The tools the agent calls in its latest answer, as the chat shows them. */
  readonly ToolCalls: ComponentType<ToolCallsPanelProps>;
  readonly ToolApproval: ComponentType<VoiceToolApprovalCardProps>;
  readonly Captions: ComponentType<VoiceCaptionsProps>;
  readonly Controls: ComponentType<VoiceControlsProps>;
};

/** The views a `VoiceView` shows unless told otherwise. */
export const DefaultVoiceViewFactory: VoiceViewFactory = Object.freeze({
  TopBar: () => null,
  Indicator: VoiceIndicator,
  ToolCalls: ToolCallsPanel,
  ToolApproval: VoiceToolApprovalCard,
  Captions: VoiceCaptions,
  Controls: VoiceControls,
});

export type VoiceViewProps = {
  /**
   * The call with the agent: `VoiceState.forSession(state)` to carry a conversation on over its
   * call, or `VoiceState.create` over a `VoiceSession` of your own.
   */
  readonly voice: VoiceState;
  /** How the agent is drawn. `glow` by default. */
  readonly visual?: VoiceVisual | undefined;
  /** Starts the call as the view shows, asking for the microphone first. Off by default. */
  readonly autoStart?: boolean | undefined;
  /**
   * Shows a camera button beside mute, and what the camera shows while it is on, for the agent
   * to look through. The app opts into the camera first: `camera: true` in the config plugin.
   * Off by default.
   */
  readonly camera?: boolean | undefined;
  /** The visual's colors while the agent talks or works. The theme's by default. */
  readonly indicatorColors?: readonly string[] | undefined;
  /** The visual's colors while the person talks. */
  readonly listeningColors?: readonly string[] | undefined;
  /** The views to change. The rest are `DefaultVoiceViewFactory`'s. */
  readonly viewFactory?: Partial<VoiceViewFactory> | undefined;
  /**
   * Called as the person hangs up, such as to close the screen. The voice of an
   * `AgentSessionState` takes the agent back to writing.
   */
  readonly onHangUp?: (() => void) | undefined;
  readonly style?: ViewStyle | undefined;
};

/** How often the level of whoever talks is read into the visual: as often as it changes on a call. */
const LEVEL_INTERVAL_MS = 33;

/** The level of whoever talks on `voice`'s call, for the visual, while the call is up. */
const useVoiceAudioLevel = (
  voice: VoiceState,
  isActive: boolean,
): SharedValue<number | null> => {
  const level = useSharedValue<number | null>(null);
  useEffect(() => {
    if (!isActive) {
      level.value = null;
      return;
    }
    const timer = setInterval(() => {
      level.value = voice.audioLevel() ?? null;
    }, LEVEL_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      level.value = null;
    };
  }, [isActive, level, voice]);
  return level;
};

/**
 * A spoken conversation with an agent: its glow or wave, moving with whoever talks, what it is
 * doing, the tools it calls, the captions, a tool's question, and the buttons to start, mute and
 * hang up. It asks for the microphone before the call, and plays the call on the speaker. The
 * counterpart of iOS's `VoiceView`.
 *
 * The call runs on `@stream-io/stream-agents/voice`, on `@stream-io/react-native-webrtc-audio-only`
 * (or the full `@stream-io/react-native-webrtc` in an app that also has Stream Video), and this
 * package's `StreamAgentsAudio`, which plays it on the speaker and hands the audio back after.
 *
 * ```tsx
 * <VoiceView voice={VoiceState.forSession(state)} autoStart onHangUp={() => setVoiceShown(false)} />
 * ```
 */
export const VoiceView = ({
  autoStart = false,
  camera = false,
  indicatorColors,
  listeningColors,
  onHangUp,
  style,
  viewFactory,
  visual = 'glow',
  voice,
}: VoiceViewProps) => {
  const { language, t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  const factory = useVoiceViewFactory(DefaultVoiceViewFactory, viewFactory);
  const {
    canStart,
    caption,
    error,
    isActive,
    isCallJoined,
    isMuted,
    pendingApproval,
    phase,
    toolCalls,
  } = useStateStore(voice.state, shownOf);
  const { isCameraWanted } = useStateStore(voice.state, cameraShown);
  const audioLevel = useVoiceAudioLevel(voice, isActive);
  const [refused, setRefused] = useState<VoiceState>();
  const mounted = useRef<VoiceState | null>(null);
  const pending = useRef<{ voice: VoiceState } | null>(null);
  useLayoutEffect(() => {
    mounted.current = voice;
    // Preserve auto-start through Strict Mode's effect replay for this same voice only.
    if (pending.current?.voice !== voice) pending.current = null;
    return () => {
      mounted.current = null;
    };
  }, [voice]);
  const start = useCallback(async () => {
    if (mounted.current !== voice || pending.current) return;
    const attempt = { voice };
    pending.current = attempt;
    setRefused(undefined);
    const stillWanted = () =>
      mounted.current === voice && pending.current === attempt;
    const allowed = await requestMicrophone(stillWanted).catch(() => false);
    if (!stillWanted()) return;
    pending.current = null;
    if (!allowed) {
      setRefused(voice);
      return;
    }
    const { canStart: startable, isActive: active } =
      voice.state.getLatestValue();
    if (startable && !active) voice.start();
  }, [voice]);

  useAutoStartOnce({ start }, autoStart);

  const reason =
    refused === voice
      ? t(
          'voice.microphoneNeeded.error',
          'Microphone permission is required to talk to the agent.',
        )
      : troubleOf(error, t);

  return (
    <View style={[styles.container, style]}>
      <factory.TopBar />
      <View style={styles.stage}>
        <factory.Indicator
          audioLevel={audioLevel}
          colors={indicatorColors}
          label={phaseLabel(phase, t, language)}
          listeningColors={listeningColors}
          state={visualizationState(phase)}
          visual={visual}
        />
        {camera ? (
          <VoiceCameraPreview style={styles.camera} voice={voice} />
        ) : null}
      </View>
      {reason ? (
        <Text
          accessibilityRole="alert"
          style={[styles.failure, { color: colors.accentError }]}
        >
          {reason}
        </Text>
      ) : null}
      {toolCalls.length > 0 ? (
        <View style={styles.inset}>
          <factory.ToolCalls toolCalls={toolCalls} />
        </View>
      ) : null}
      {pendingApproval ? (
        <View style={styles.inset}>
          <factory.ToolApproval
            approval={pendingApproval}
            key={pendingApproval.request.id}
            onDecide={(allowed) =>
              voice.decideTool(pendingApproval.request.id, allowed)
            }
          />
        </View>
      ) : null}
      <factory.Captions caption={isCallJoined ? caption : undefined} />
      <factory.Controls
        canMute={isCallJoined}
        canStart={canStart}
        failed={phase.kind === 'failed'}
        isActive={isActive}
        isCameraEnabled={isCameraWanted}
        isMuted={isMuted}
        onHangUp={() => {
          pending.current = null;
          voice.hangUp();
          onHangUp?.();
        }}
        onStart={() => void start()}
        onToggleCamera={
          camera ? () => voice.setCameraEnabled(!isCameraWanted) : undefined
        }
        onToggleMute={() => voice.toggleMute()}
      />
    </View>
  );
};

/** Whether the camera is on or coming on, for its button: a tap while it comes on takes it back. */
const cameraShown = ({
  isCameraEnabled,
  isCameraStarting,
}: {
  readonly isCameraEnabled: boolean;
  readonly isCameraStarting: boolean;
}) => ({ isCameraWanted: isCameraEnabled || isCameraStarting });

const styles = StyleSheet.create({
  camera: {
    borderRadius: primitives.radiusLg,
    bottom: primitives.spacingMd,
    end: primitives.spacingMd,
    height: 160,
    overflow: 'hidden',
    position: 'absolute',
    width: 120,
  },
  container: { flex: 1 },
  failure: {
    fontSize: primitives.typographyFontSizeSm,
    paddingHorizontal: primitives.spacingXl,
    paddingBottom: primitives.spacingXs,
    textAlign: 'center',
  },
  inset: {
    paddingBottom: primitives.spacingSm,
    paddingHorizontal: primitives.spacingMd,
  },
  stage: { alignItems: 'center', flex: 1, justifyContent: 'center' },
});
