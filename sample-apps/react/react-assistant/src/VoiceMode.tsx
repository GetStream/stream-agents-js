import { VoiceView } from '@stream-io/stream-agents-react/voice';
import { useEffect, useRef } from 'react';

import type { ChatScreen } from './chatScreen';
import { questions } from './deviceTools';
import { useStore } from './store';

/**
 * Talking to Juno, over the conversation that was open: in its pane beside the sidebar on a wide
 * window, over everything on a narrow one.
 *
 * What is said on the call is written into the conversation's channel, so the chat shows it. The
 * session's socket stays open the whole time and runs this page's tools, and a tool that asks first
 * asks here, on a card over the call. Stream's `VoiceView` shows the conversation's `VoiceState`:
 * the agent, the captions and what failed; the call plays the agent itself, and where the browser
 * blocks its audio, `VoiceView` offers a tap to hear it. A new conversation has no session until
 * the call opens one.
 *
 * The chat's button, or Escape, goes back to the chat with the call going on: its bar over the
 * conversation comes back here. `ChatScreen` closes voice mode once the call is over.
 *
 * The camera button shows Juno what the camera is pointing at: the session answers the vision
 * skill's requests to look with what the camera showed, and the preview is that view.
 */
export function VoiceMode({ screen }: { screen: ChatScreen }) {
  const { voice } = useStore(screen);
  const root = useRef<HTMLDivElement>(null);

  // The button that opened it is behind it now.
  useEffect(() => root.current?.focus(), []);

  useEffect(() => {
    // Escape is voice mode's own only while nothing else has the focus or has acted on it: beside
    // the sidebar it would otherwise close on somebody clearing the search, and under it, on a
    // narrow window, on somebody closing it.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const focused = document.activeElement;
      const isOurs =
        !focused ||
        focused === document.body ||
        root.current?.contains(focused);
      if (isOurs) screen.openChat(voice?.state.getLatestValue().waitingInChat);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, voice]);

  return (
    <div
      aria-label="Talking to Juno"
      className="voice-mode"
      ref={root}
      role="dialog"
      tabIndex={-1}
    >
      {voice && (
        <VoiceView
          camera
          className="voice-view"
          onOpenChat={(waiting) => screen.openChat(waiting)}
          questions={questions}
          title="Juno"
          voice={voice}
        />
      )}
    </div>
  );
}
