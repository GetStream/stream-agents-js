import {
  type AIUIHostOptions,
  aiUILinkScheme,
  isWebOrEmailLink,
  AIUIHost as SharedAIUIHost,
} from '@stream-io/stream-agents/react';

// The same as React Native's: each link is given as its text.
export { type AIUIHostOptions, isWebOrEmailLink };

// Opens a web or email link the host allows: an email in the person's mail app, a web link in a
// new tab that can't reach the page.
const openInBrowser = (url: string) => {
  if (typeof window === 'undefined') return;
  if (aiUILinkScheme(url) === 'mailto') window.location.assign(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
};

/**
 * The generated UI of one conversation: the renderers of the formats the agent writes, the
 * app's components and tools, what each reply's UI was left in, and where what the person does
 * goes. Give it to `MessageList` as `ui`; keep one per conversation, for as long as it shows.
 * The counterpart of `AIUIHost` in StreamChatAI.
 */
export class AIUIHost extends SharedAIUIHost {
  constructor(options: AIUIHostOptions) {
    super(options, openInBrowser);
  }
}
