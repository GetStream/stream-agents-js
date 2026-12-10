---
'@stream-io/stream-agents': minor
---

`session.chat()`, `AgentChat` and `AgentSessionState` read Stream Chat through a small client of the package's own, so an app no longer needs `stream-chat`, nor to import `@stream-io/stream-agents/chat` for its side effect. The client keeps its socket up (pings, a fresh token when one expires, redialling with backoff, at once when the network or the app comes back) and reads each channel on screen again after a reconnect. `session.chat()` hands out its `ChatChannel`, typed with `ChatChannel`, `ChatChannelState` and `ChatMessage`.

An app that shows Stream Chat itself keeps handing its `StreamChat` to `client.use({ chat })`, so there is one socket. Breaking: that client has to be stream-chat 10; stream-chat 9 is no longer supported, and the `stream-chat` peer range is now `^10.0.2`.

`NetworkSource` takes an optional `subscribeForeground`, for a runtime that can say when the app comes back to the foreground.
