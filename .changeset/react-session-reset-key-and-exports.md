---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Add an optional `resetKey` to `useAgentSessionState` so apps can start a fresh conversation in place (for example, from a "New chat" button) without unmounting the component tree, and re-export `useStateStore` and `UseAgentSessionStateOptions` from `@stream-io/stream-agents-react` and `@stream-io/stream-agents-react-native`.
