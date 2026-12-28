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
import {
  openQuestion,
  type UserQuestions,
  type UserQuestionsValue,
} from '@stream-io/stream-agents';
import type {
  VoiceChatPrompt,
  VoiceState,
  VoiceStateValue,
} from '@stream-io/stream-agents/voice';
import { type ComponentType, useEffect, useMemo, useRef } from 'react';

import { IconSpeaker } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import {
  NeedsInputCard,
  type NeedsInputCardProps,
} from '../tools/NeedsInputCard.js';
import {
  ToolCallsPanel,
  type ToolCallsPanelProps,
} from '../tools/ToolCallsPanel.js';
import { VoiceCameraPreview } from './VoiceCameraPreview.js';
import { VoiceCaptions, type VoiceCaptionsProps } from './VoiceCaptions.js';
import {
  VoiceChatPromptView,
  type VoiceChatPromptViewProps,
} from './VoiceChatPromptView.js';
import { VoiceControls, type VoiceControlsProps } from './VoiceControls.js';
import { VoiceIndicator, type VoiceIndicatorProps } from './VoiceIndicator.js';
import {
  VoiceToolApprovalCard,
  type VoiceToolApprovalCardProps,
} from './VoiceToolApprovalCard.js';
import { VoiceTopBar, type VoiceTopBarProps } from './VoiceTopBar.js';

/**
 * The views of a `VoiceView`, one per slot: the counterpart of iOS's `VoiceViewFactory`. Pass the
 * slots to change as `viewFactory`; the rest are `DefaultVoiceViewFactory`'s.
 */
export type VoiceViewFactory = {
  /** Over the call: who the person talks to, and how long the call has lasted. */
  readonly TopBar: ComponentType<VoiceTopBarProps>;
  readonly Indicator: ComponentType<VoiceIndicatorProps>;
  /** The tools the agent calls in its latest answer, as the chat shows them. */
  readonly ToolCalls: ComponentType<ToolCallsPanelProps>;
  readonly ToolApproval: ComponentType<VoiceToolApprovalCardProps>;
  /** A question the agent asks over the call, answered on a card: `NeedsInputCard`. */
  readonly Question: ComponentType<NeedsInputCardProps>;
  readonly Captions: ComponentType<VoiceCaptionsProps>;
  /** What says that something waits in the chat. It needs `onOpenChat`. */
  readonly ChatPrompt: ComponentType<VoiceChatPromptViewProps>;
  readonly Controls: ComponentType<VoiceControlsProps>;
};

/** The views a `VoiceView` shows unless told otherwise. */
export const DefaultVoiceViewFactory: VoiceViewFactory = Object.freeze({
  TopBar: (props: VoiceTopBarProps) => <VoiceTopBar {...props} />,
  Indicator: (props: VoiceIndicatorProps) => <VoiceIndicator {...props} />,
  ToolCalls: (props: ToolCallsPanelProps) => <ToolCallsPanel {...props} />,
  ToolApproval: (props: VoiceToolApprovalCardProps) => (
    <VoiceToolApprovalCard {...props} />
  ),
  Question: (props: NeedsInputCardProps) => <NeedsInputCard {...props} />,
  Captions: (props: VoiceCaptionsProps) => <VoiceCaptions {...props} />,
  ChatPrompt: (props: VoiceChatPromptViewProps) => (
    <VoiceChatPromptView {...props} />
  ),
  Controls: (props: VoiceControlsProps) => <VoiceControls {...props} />,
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
  /**
   * Starts the call as the view shows. Off by default: a browser asks for the microphone and
   * plays the agent only after a click, such as on the Talk button.
   */
  readonly autoStart?: boolean | undefined;
  /** The visual's colors while the agent talks or works. The theme's accent color by default. */
  readonly indicatorColors?: readonly string[] | undefined;
  /**
   * The visual's colors while the person talks, such as `DEFAULT_LISTENING_COLORS`.
   * `indicatorColors` by default.
   */
  readonly listeningColors?: readonly string[] | undefined;
  /**
   * The questions the agent asks with `questions.tool()`: the one waiting for an answer shows on
   * a card over the call, as it does in the chat's reply.
   */
  readonly questions?: UserQuestions | undefined;
  /**
   * Shows a camera button beside mute, and what the camera shows while it is on, for the agent
   * to look through. Off by default.
   */
  readonly camera?: boolean | undefined;
  /** The views to change. The rest are `DefaultVoiceViewFactory`'s. */
  readonly viewFactory?: Partial<VoiceViewFactory> | undefined;
  /**
   * Called as the person hangs up, such as to close the screen. The voice of an
   * `AgentSessionState` takes the agent back to writing.
   */
  readonly onHangUp?: (() => void) | undefined;
  /**
   * Shows the chat, such as by closing this screen: the call goes on. With it, the call has a chat
   * button, and says when something waits in the chat, which is what this is called with.
   */
  readonly onOpenChat?:
    ((waiting: VoiceChatPrompt | undefined) => void) | undefined;
  /**
   * Called once the call is over: hung up, left by the agent, or lost. One that could not be
   * joined stays on the screen, with the reason and a button to retry: its chat button calls this
   * where there is no `onOpenChat`.
   */
  readonly onClose?: (() => void) | undefined;
  readonly className?: string | undefined;
};

/**
 * A spoken conversation with an agent: who it is and how long the call has lasted, its glow or
 * wave, moving with whoever talks, the tools it calls, a tool's question, a question the agent
 * asks, the captions, what waits in the chat, and the buttons to start, mute, turn the camera on
 * with `camera`, open the chat with `onOpenChat`, and hang up. The call plays the agent by itself;
 * where the browser's autoplay policy blocks it, a "Tap to hear the agent" button plays it. The
 * counterpart of iOS's `VoiceView`.
 *
 * ```tsx
 * <VoiceView voice={VoiceState.forSession(state)} onClose={hide} onOpenChat={hide} />
 * ```
 */
export const VoiceView = ({
  autoStart = false,
  camera = false,
  className,
  indicatorColors,
  listeningColors,
  onClose,
  onHangUp,
  onOpenChat,
  questions,
  title,
  viewFactory,
  visual = 'glow',
  voice,
}: VoiceViewProps) => {
  const { t, language } = useAgentTranslation();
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
  const { isAudioBlocked, isCameraWanted, joinedAt, waitingInChat } =
    useStateStore(voice.state, callShown);
  const audioLevel = useMemo(() => () => voice.audioLevel(), [voice]);

  useAutoStartOnce(voice, autoStart);

  const close = useRef(onClose);
  useEffect(() => {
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
      onOpenChat(waitingInChat);
    });

  const reason = troubleOf(error, t);
  const hasFailed = phase.kind === 'failed';
  const isConnecting = phase.kind === 'connecting';
  // What the person said gives way once they stop: to "Thinking...", which stays until the
  // agent's own words show.
  const isAnswered =
    phase.kind === 'thinking' ||
    phase.kind === 'working' ||
    phase.kind === 'speaking';
  const said = isAnswered && caption?.isPerson ? undefined : caption;
  const doing = isConnecting
    ? t('voice.call.connecting.label', 'Connecting...')
    : isCallJoined && isMuted
      ? t('voice.muted.text', "You're muted")
      : phase.kind === 'thinking' ||
          (phase.kind === 'speaking' && caption?.isPerson)
        ? t('voice.thinking.text', 'Thinking...')
        : phase.kind === 'working'
          ? phaseLabel(phase, t, language)
          : undefined;

  return (
    <div className={cx('str-agents', 'str-agents__voice', className)}>
      <factory.TopBar
        isConnecting={isConnecting}
        joinedAt={joinedAt}
        title={title ?? t('voice.call.assistant.title', 'Assistant')}
      />
      <div className="str-agents__voice__body">
        <div className="str-agents__voice__stage">
          <factory.Indicator
            audioLevel={audioLevel}
            colors={indicatorColors}
            label={phaseLabel(phase, t, language)}
            listeningColors={listeningColors}
            showStatusLabel={false}
            state={visualizationState(phase)}
            visual={visual}
          />
          {isCallJoined && isAudioBlocked && (
            <button
              className="str-agents__button str-agents__voice__resume-audio"
              onClick={() => void voice.resumeAudio()}
              type="button"
            >
              <IconSpeaker />
              {t(
                'voice.resumeAudio.accessibilityLabel',
                'Tap to hear the agent',
              )}
            </button>
          )}
          {reason && (
            <p className="str-agents__voice__failure" role="alert">
              {reason}
            </p>
          )}
          {toolCalls.length > 0 && (
            <factory.ToolCalls
              className="str-agents__voice__tool-calls"
              toolCalls={toolCalls}
            />
          )}
          {pendingApproval && (
            <factory.ToolApproval
              approval={pendingApproval}
              key={pendingApproval.request.id}
              onDecide={(allowed) =>
                voice.decideTool(pendingApproval.request.id, allowed)
              }
            />
          )}
          {questions && (
            <OpenQuestion questions={questions} View={factory.Question} />
          )}
        </div>
        {camera && (
          <VoiceCameraPreview
            className="str-agents__voice__camera"
            voice={voice}
          />
        )}
      </div>
      <div className="str-agents__voice__words">
        <factory.Captions
          caption={isCallJoined ? said : undefined}
          status={doing}
        />
        {openChat && (
          // Always there, for the prompt to be announced as it comes.
          <div aria-live="polite" className="str-agents__voice__chat-prompt">
            {waitingInChat && (
              <factory.ChatPrompt onPress={openChat} prompt={waitingInChat} />
            )}
          </div>
        )}
      </div>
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
          hangUpCall(voice);
          onHangUp?.();
        }}
        onOpenChat={
          // A call that could not be joined doesn't close by itself.
          openChat ?? (hasFailed && onClose ? () => onClose() : undefined)
        }
        onStart={() => voice.start()}
        onToggleCamera={
          camera ? () => voice.setCameraEnabled(!isCameraWanted) : undefined
        }
        onToggleMute={() => voice.toggleMute()}
      />
    </div>
  );
};

/**
 * What else of the call shows. A click on the camera button while the camera comes on takes it
 * back.
 */
const callShown = ({
  isAudioBlocked,
  isCameraEnabled,
  isCameraStarting,
  joinedAt,
  waitingInChat,
}: VoiceStateValue) => ({
  isAudioBlocked,
  isCameraWanted: isCameraEnabled || isCameraStarting,
  joinedAt,
  waitingInChat,
});

const openSelector = ({ asked }: UserQuestionsValue) => ({
  open: openQuestion(asked),
});

const OpenQuestion = ({
  questions,
  View,
}: {
  readonly questions: UserQuestions;
  readonly View: ComponentType<NeedsInputCardProps>;
}) => {
  const { open } = useStateStore(questions.state, openSelector);
  if (!open) {
    return null;
  }
  return (
    <View
      className="str-agents__voice-question"
      key={open.callId}
      onAnswer={(answer) => questions.answer(open.callId, answer)}
      question={open.question}
    />
  );
};
