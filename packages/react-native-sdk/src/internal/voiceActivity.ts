import { StateStore } from '@stream-io/state-store';

/**
 * Whether a voice call holds the audio session, from the moment it asks for it until it hands
 * it back. Dictation is refused meanwhile (the composer disables its microphone), since its own
 * audio session would cut the call's microphone off. Kept apart from the call itself, so the chat
 * reads it without loading the call client.
 */
export const voiceActivity = new StateStore<{ readonly isLive: boolean }>({
  isLive: false,
});

export const isVoiceLive = () => voiceActivity.getLatestValue().isLive;

export const setVoiceLive = (isLive: boolean) => {
  if (isVoiceLive() !== isLive) voiceActivity.next({ isLive });
};

/** The error dictation is refused with while a voice call is live, natively and here alike. */
export const VOICE_ACTIVE = 'voice-active';
