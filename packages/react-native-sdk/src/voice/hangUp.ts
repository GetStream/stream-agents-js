import type { VoiceState } from '@stream-io/stream-agents/voice';

/** Hangs up. A tool still asking is declined first, so nothing runs that nobody allowed. */
export const hangUpCall = (voice: VoiceState) => {
  const { pendingApproval } = voice.state.getLatestValue();
  if (pendingApproval && !pendingApproval.isSending) {
    voice.decideTool(pendingApproval.request.id, false);
  }
  voice.hangUp();
};
