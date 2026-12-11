import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import { useStableCallback } from '@stream-io/stream-agents/react';
import {
  VoiceState,
  type VoiceStateValue,
} from '@stream-io/stream-agents/video';
import { useEffect, useState } from 'react';

const callShown = ({ isActive, isCallJoined, phase }: VoiceStateValue) => ({
  isActive,
  isCallJoined,
  phase,
});

/**
 * Voice mode on a written conversation, and back: `start` puts the agent on the session's call
 * with everything said so far, and what is said there is written into the same conversation;
 * `end` takes the agent back to writing. Pass `start` to the composer's `onStartVoice`, and show
 * `VoiceView` over `voice` while `isVoiceShown`.
 *
 * Voice mode closes by itself once the call is over, as when the agent leaves it. A call that
 * could not be joined stays shown, saying why, until `end`. The call is hung up when the component
 * that holds this hook unmounts.
 *
 * ```tsx
 * const { voice, isVoiceShown, start, end } = useVoiceSwitch(state);
 * return isVoiceShown && voice ? (
 *   <VoiceView voice={voice} onHangUp={end} />
 * ) : (
 *   <AgentSessionView state={state} componentFactory={{ MessageComposer: (props) => (
 *     <MessageComposer {...props} onStartVoice={start} />
 *   ) }} />
 * );
 * ```
 */
export const useVoiceSwitch = (state: AgentSessionState) => {
  const [voice, setVoice] = useState<VoiceState | undefined>();

  // Closes voice mode once the call it started is over by itself.
  useEffect(() => {
    if (!voice) {
      return;
    }
    let joined = false;
    return voice.state.subscribeWithSelector(
      callShown,
      ({ isActive, isCallJoined, phase }) => {
        joined ||= isCallJoined;
        if (!isActive && joined && phase.kind !== 'failed') {
          setVoice((shown) => (shown === voice ? undefined : shown));
        }
      },
    );
  }, [voice]);

  // Hangs up when the views that show voice mode go away, rather than leave the call and the
  // microphone on with nothing to end them.
  const hangUpShown = useStableCallback(() => voice?.hangUp());
  useEffect(() => () => hangUpShown(), [hangUpShown]);

  const start = useStableCallback(() => {
    if (voice) {
      return;
    }
    const next = VoiceState.forSession(state);
    next.start();
    setVoice(next);
  });
  const end = useStableCallback(() => {
    voice?.hangUp();
    setVoice(undefined);
  });

  return { voice, isVoiceShown: voice !== undefined, start, end } as const;
};
