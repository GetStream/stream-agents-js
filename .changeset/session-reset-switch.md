---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Add `reset()` and `switchTo(sessionId)` to `AgentSessionState`, so an app can start a new conversation (a "New chat" button) or carry on another one from a history list in place: the state and its store stay the same, so the composer and what was typed are kept, and the conversation before is detached rather than ended, or deleted when nothing happened in it. `client.agent(name)` now returns the same handle for a name each time. `useStateStore` is re-exported from `@stream-io/stream-agents-react` and `@stream-io/stream-agents-react-native`.

Breaking: `useAgentSessionState` now keeps one state for as long as the agent handle is the same. A changed `sessionId` moves that state to the conversation it names (and undefined to a new one), detaching the one before instead of making a new state and closing the old conversation. `closeOnDispose` now ends only a conversation the state started: one carried on by its id, as `sessionId` or `switchTo` names it, is always detached on `close()`.
