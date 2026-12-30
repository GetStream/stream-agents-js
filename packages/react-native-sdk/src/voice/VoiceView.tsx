import {
  hangUpCall,
  phaseLabel,
  shownOf,
  troubleOf,
  useAutoStartOnce,
  useStateStore,
  useVoiceViewFactory,
  visualizationState,
  type VoiceVisual,
  whenCallEnds,
} from '@stream-io/stream-agents/react';
import type {
  VoiceState,
  VoiceStateValue,
} from '@stream-io/stream-agents/voice';
import {
  type ComponentType,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';

import { primitives } from '../internal/tokens';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import {
  ToolCallsPanel,
  type ToolCallsPanelProps,
} from '../tools/ToolCallsPanel';
import { requestMicrophone } from './callAudio';
import { useVoiceAudioLevel } from './useVoiceAudioLevel';
import { VoiceCameraPreview } from './VoiceCameraPreview';
import { VoiceCaptions, type VoiceCaptionsProps } from './VoiceCaptions';
import {
  VoiceChatPromptView,
  type VoiceChatPromptViewProps,
} from './VoiceChatPromptView';
import { VoiceControls, type VoiceControlsProps } from './VoiceControls';
import { VoiceIndicator, type VoiceIndicatorProps } from './VoiceIndicator';
import {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './VoiceToolApprovalCard';
import { VoiceTopBar, type VoiceTopBarProps } from './VoiceTopBar';

/**
 * The views of a `VoiceView`, one per slot: the counterpart of iOS's `VoiceViewFactory`. Pass the
 * slots to change as `viewFactory`; the rest are `DefaultVoiceViewFactory`'s.
 */
export type VoiceViewFactory = {
  readonly TopBar: ComponentType<VoiceTopBarProps>;
  readonly Indicator: ComponentType<VoiceIndicatorProps>;
  /** The tools the agent calls in its latest answer, as the chat shows them. */
  readonly ToolCalls: ComponentType<ToolCallsPanelProps>;
  readonly ToolApproval: ComponentType<VoiceToolApprovalCardProps>;
  readonly Captions: ComponentType<VoiceCaptionsProps>;
  /** What says that something waits in the chat. It needs `onOpenChat`. */
  readonly ChatPrompt: ComponentType<VoiceChatPromptViewProps>;
  readonly Controls: ComponentType<VoiceControlsProps>;
};

/** The views a `VoiceView` shows unless told otherwise. */
export const DefaultVoiceViewFactory: VoiceViewFactory = Object.freeze({
  TopBar: VoiceTopBar,
  Indicator: VoiceIndicator,
  ToolCalls: ToolCallsPanel,
  ToolApproval: VoiceToolApprovalCard,
  Captions: VoiceCaptions,
  ChatPrompt: VoiceChatPromptView,
  Controls: VoiceControls,
});

export type VoiceViewProps = {
  /**
   * The call with the agent: `VoiceState.forSession(state)` to carry a conversation on over its
   * call, or `VoiceState.create` over a `VoiceSession` of your own.
   */
  readonly voice: VoiceState;
  /** Who the person talks to, over the call. "Assistant" by default. */
  readonly title?: string | undefined;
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
  /** The visual's colors while the person talks. `DEFAULT_LISTENING_COLORS` by default. */
  readonly listeningColors?: readonly string[] | undefined;
  /** The views to change. The rest are `DefaultVoiceViewFactory`'s. */
  readonly viewFactory?: Partial<VoiceViewFactory> | undefined;
  /**
   * Called as the person hangs up, such as to close the screen. The voice of an
   * `AgentSessionState` takes the agent back to writing.
   */
  readonly onHangUp?: (() => void) | undefined;
  /**
   * Shows the chat, such as by closing this screen: the call goes on, with `VoiceCallBar` over the
   * chat. With it, the call has a chat button, and says when something waits in the chat.
   */
  readonly onOpenChat?: (() => void) | undefined;
  /**
   * Called once the call is over: hung up, left by the agent, or lost. The chat says how, so a
   * screen can close. One that could not be joined stays on the screen, with the reason and a
   * button to retry: its chat button calls this where there is no `onOpenChat`.
   */
  readonly onClose?: (() => void) | undefined;
  readonly style?: ViewStyle | undefined;
};

/**
 * A spoken conversation with an agent: who it is and how long the call has lasted, its glow or wave,
 * moving with whoever talks, the tools it calls, a tool's question, the captions, what waits in the
 * chat, and the buttons to start, mute, open the chat and hang up. It asks for the microphone before the call, and plays the call on the speaker. The
 * counterpart of iOS's `VoiceView`.
 *
 * The call runs on `@stream-io/stream-agents/voice`, on `@stream-io/react-native-webrtc-audio-only`
 * (or the full `@stream-io/react-native-webrtc` in an app that also has Stream Video), and this
 * package's `StreamAgentsAudio`, which plays it on the speaker and hands the audio back after.
 *
 * ```tsx
 * <VoiceView voice={VoiceState.forSession(state)} autoStart onClose={hide} onOpenChat={hide} />
 * ```
 */
export const VoiceView = ({
  autoStart = false,
  camera = false,
  indicatorColors,
  listeningColors,
  onClose,
  onHangUp,
  onOpenChat,
  style,
  title,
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
  const { isCameraWanted, joinedAt, waitingInChat } = useStateStore(
    voice.state,
    callShown,
  );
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

  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    // The chat was in front of the person until this screen showed.
    voice.markChatSeen();
    return whenCallEnds(voice, () => close.current?.());
  }, [voice]);

  const openChat =
    onOpenChat &&
    (() => {
      voice.markChatSeen();
      onOpenChat();
    });

  const reason =
    refused === voice
      ? t(
          'voice.microphoneNeeded.error',
          'Microphone permission is required to talk to the agent.',
        )
      : troubleOf(error, t);

  const hasFailed = phase.kind === 'failed';
  const isConnecting = phase.kind === 'connecting';
  const isListening = phase.kind === 'listening';
  // What the person said gives way once they stop: to "Thinking...", which stays until the
  // agent's own words show.
  const isAnswered =
    phase.kind === 'thinking' ||
    phase.kind === 'working' ||
    phase.kind === 'speaking';
  const said = isAnswered && caption?.isPerson ? undefined : caption;
  const doing = isConnecting
    ? t('voice.call.connecting.label', 'Connecting...')
    : isMuted
      ? t('voice.muted.text', "You're muted")
      : phase.kind === 'thinking' ||
          (phase.kind === 'speaking' && caption?.isPerson)
        ? t('voice.thinking.text', 'Thinking...')
        : phase.kind === 'working'
          ? phaseLabel(phase, t, language)
          : undefined;

  return (
    <View style={[styles.container, style]}>
      <factory.TopBar
        isConnecting={isConnecting}
        joinedAt={joinedAt}
        title={title ?? t('voice.call.assistant.title', 'Assistant')}
      />
      <View style={styles.body}>
        {/* Under the rest, for a tool's question to stay in reach. */}
        {camera ? (
          <VoiceCameraPreview style={styles.camera} voice={voice} />
        ) : null}
        <ScrollView
          alwaysBounceVertical={false}
          contentContainerStyle={styles.stage}
          showsVerticalScrollIndicator={false}
        >
          <factory.Indicator
            audioLevel={audioLevel}
            colors={indicatorColors}
            label={isListening ? phaseLabel(phase, t, language) : ''}
            listeningColors={listeningColors}
            state={visualizationState(phase)}
            visual={visual}
          />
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
        </ScrollView>
      </View>
      <View style={styles.captions}>
        <factory.Captions
          caption={isCallJoined ? said : undefined}
          status={doing}
        />
        {openChat && waitingInChat ? (
          <factory.ChatPrompt onPress={openChat} prompt={waitingInChat} />
        ) : null}
      </View>
      <factory.Controls
        canMute={isActive}
        canOpenChat={isCallJoined}
        canStart={canStart}
        canUseCamera={isCallJoined}
        chatBadge={waitingInChat?.count}
        failed={hasFailed}
        isActive={isActive}
        isCameraEnabled={isCameraWanted}
        isMuted={isMuted}
        onHangUp={() => {
          pending.current = null;
          hangUpCall(voice);
          onHangUp?.();
        }}
        onOpenChat={
          // A call that could not be joined doesn't close by itself.
          openChat ?? (hasFailed && onClose ? () => onClose() : undefined)
        }
        onStart={() => void start()}
        onToggleCamera={
          camera ? () => voice.setCameraEnabled(!isCameraWanted) : undefined
        }
        onToggleMute={() => voice.toggleMute()}
      />
    </View>
  );
};

/** The call's times, what waits in the chat, and whether the camera is on or coming on. */
const callShown = ({
  isCameraEnabled,
  isCameraStarting,
  joinedAt,
  waitingInChat,
}: VoiceStateValue) => ({
  // A tap on the camera's button while it comes on takes it back.
  isCameraWanted: isCameraEnabled || isCameraStarting,
  joinedAt,
  waitingInChat,
});

const styles = StyleSheet.create({
  body: { flex: 1 },
  camera: {
    borderRadius: primitives.radiusLg,
    end: primitives.spacingMd,
    height: 160,
    overflow: 'hidden',
    position: 'absolute',
    top: primitives.spacingMd,
    width: 120,
  },
  captions: {
    gap: primitives.spacingXs,
    paddingHorizontal: primitives.spacingMd,
  },
  container: { flex: 1 },
  failure: {
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
    paddingHorizontal: primitives.spacingXl,
    textAlign: 'center',
  },
  inset: { alignSelf: 'stretch', paddingHorizontal: primitives.spacingMd },
  stage: {
    alignItems: 'center',
    flexGrow: 1,
    gap: primitives.spacingXl,
    justifyContent: 'center',
    paddingVertical: primitives.spacingMd,
  },
});
