import {
  hangUpCall,
  useCallTime,
  useIsomorphicLayoutEffect,
  useStateStore,
  visualizationState,
} from '@stream-io/stream-agents/react';
import type {
  VoiceState,
  VoiceStateValue,
} from '@stream-io/stream-agents/voice';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import {
  IconHangUp,
  IconMicrophoneOffSolid,
  IconMicrophoneSolid,
} from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';
import { cx } from '../internal/utils.js';
import { VoiceIndicator } from './VoiceIndicator.js';

export type VoiceCallBarProps = {
  /** The call: `VoiceState.forSession(state)`. The bar shows while it is up. */
  readonly voice: VoiceState;
  /** Called as the bar is pressed, to show the call's screen again. */
  readonly onOpenCall: () => void;
  /**
   * Whether the bar shows while the call is up: false while the call's screen is open. True by
   * default. Keep the bar rendered for it to close smoothly.
   */
  readonly isVisible?: boolean | undefined;
  readonly className?: string | undefined;
};

/** The bar is gone by then, should the browser not say that its transition ended. */
const CLOSED_MS = 400;

const barShown = ({ isActive, isMuted, joinedAt, phase }: VoiceStateValue) => ({
  isActive,
  isMuted,
  joinedAt,
  phase,
});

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
  className,
  isVisible = true,
  onOpenCall,
  voice,
}: VoiceCallBarProps) => {
  const { t } = useAgentTranslation();
  const now = useStateStore(voice.state, barShown);
  const isShown = isVisible && now.isActive;
  const [isRendered, setIsRendered] = useState(isShown);
  // What shows as the bar closes, once the call is over.
  const [latest, setLatest] = useState(now);
  if (isShown && !isRendered) {
    setIsRendered(true);
  }
  if (isShown && latest !== now) {
    setLatest(now);
  }

  const bar = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    // Not as a prop, which React 18 and 19 take differently.
    bar.current?.toggleAttribute('inert', !isShown);
  }, [isRendered, isShown]);
  const isClosing = isRendered && !isShown;
  useEffect(() => {
    if (!isClosing) {
      return;
    }
    const timer = setTimeout(() => setIsRendered(false), CLOSED_MS);
    return () => clearTimeout(timer);
  }, [isClosing]);

  const audioLevel = useMemo(() => () => voice.audioLevel(), [voice]);
  const hintId = useId();
  if (!isRendered) {
    return null;
  }
  const { isMuted, joinedAt, phase } = isShown ? now : latest;
  const muteLabel = isMuted
    ? t('voice.unmute.accessibilityLabel', 'Unmute microphone')
    : t('voice.mute.accessibilityLabel', 'Mute microphone');
  const hangUpLabel = t('voice.hangUp.accessibilityLabel', 'Hang up');
  return (
    <div
      className={cx('str-agents', 'str-agents__voice-call-bar', className)}
      onTransitionEnd={({ currentTarget, propertyName, target }) => {
        if (
          isClosing &&
          target === currentTarget &&
          propertyName === 'opacity'
        ) {
          setIsRendered(false);
        }
      }}
      ref={bar}
    >
      <div className="str-agents__voice-call-bar__fold">
        <div className="str-agents__voice-call-bar__content">
          <button
            aria-describedby={hintId}
            className="str-agents__voice-call-bar__open"
            onClick={onOpenCall}
            type="button"
          >
            <span aria-hidden className="str-agents__voice-call-bar__glow">
              <VoiceIndicator
                audioLevel={audioLevel}
                label=""
                showStatusLabel={false}
                size={40}
                state={visualizationState(phase)}
              />
            </span>
            <span className="str-agents__voice-call-bar__words">
              <span className="str-agents__voice-call-bar__title">
                {t('voice.bar.title', 'In voice call')}
              </span>
              <span className="str-agents__voice-call-bar__status">
                {joinedAt === undefined ? (
                  t('voice.call.connecting.label', 'Connecting...')
                ) : (
                  <Time isMuted={isMuted} joinedAt={joinedAt} />
                )}
              </span>
            </span>
          </button>
          <span hidden id={hintId}>
            {t('voice.bar.open.accessibilityHint', 'Opens the call')}
          </span>
          <button
            aria-label={muteLabel}
            aria-pressed={isMuted}
            className="str-agents__voice-call-bar__button"
            onClick={() => voice.toggleMute()}
            title={muteLabel}
            type="button"
          >
            <span>
              {isMuted ? <IconMicrophoneOffSolid /> : <IconMicrophoneSolid />}
            </span>
          </button>
          <button
            aria-label={hangUpLabel}
            className="str-agents__voice-call-bar__button str-agents__voice-call-bar__button--hang-up"
            onClick={() => hangUpCall(voice)}
            title={hangUpLabel}
            type="button"
          >
            <span>
              <IconHangUp />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

/** On its own, so only this is rendered each second. */
const Time = ({
  isMuted,
  joinedAt,
}: {
  readonly isMuted: boolean;
  readonly joinedAt: number;
}) => {
  const { t } = useAgentTranslation();
  const duration = useCallTime(joinedAt);
  return isMuted
    ? t('voice.bar.muted.label', 'Muted · {{ duration }}', { duration })
    : duration;
};
