/**
 * React hooks over a session, opted into by importing this entry:
 *
 * ```ts
 * import { useStateStore, useTool, useToolCall } from "@stream-io/stream-agents/react";
 * ```
 *
 * Its own entry point so `react` is resolved only for an app that asked for it. A `state` is
 * read with `useStateStore`, as the hooks here do:
 *
 * ```ts
 * const { turns, activity } = useStateStore(session.state, shown);
 * ```
 *
 * Without a selector it answers the whole state, shown again on every change. It is
 * `@stream-io/state-store`'s own, re-exported here, on React's own `useSyncExternalStore`, so an
 * app needs no shim. It takes a selector declared outside the component or memoised.
 */

import { useStateStore } from '@stream-io/state-store/react-bindings';

export { useStateStore };

// What the React and React Native views share, one barrel per area of them.
export * from './react/internal/index.js';

export * from './react/i18n/index.js';

export * from './react/session/index.js';

export * from './react/history/index.js';

export * from './react/reasoning/index.js';

export * from './react/message/index.js';

export * from './react/tools/index.js';

export * from './react/generative-ui/index.js';

export * from './react/composer/index.js';

export * from './react/voice/index.js';

// The live level of a microphone, for a composer's dictation waveform as for a call's visuals.
export { AudioLevel } from './voice/audio-level.js';

// The hooks over a session and a written conversation.
export { useTranscript } from './react/hooks/transcript.js';
export { useAgentChatSessionState } from './react/hooks/agent-chat.js';
export {
  type AgentConversation,
  type AgentConversationApprover,
  type AgentConversationOptions,
  useAgentConversation,
} from './react/hooks/agent-conversation.js';
export { useToolCall, useTurnToolCalls } from './react/hooks/tool-calls.js';
export { useSessionEvent } from './react/hooks/session-event.js';
export { useTool } from './react/hooks/tool.js';
/** @internal What `useTool` does as it mounts, for the tests. */
export { offerTool } from './react/hooks/tool.js';
