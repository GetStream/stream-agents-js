# @stream-io/stream-agents

## 0.9.3 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents%400.9.2...%40stream-io%2Fstream-agents%400.9.3)) (2026-12-10)

### ⚠ BREAKING CHANGES

- A call, microphone or camera failure that is rejected with a plain object, as React Native's WebRTC does when the camera can't start, now keeps that object's `message` in `voice.state.failure` instead of showing "[object Object]". ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))
- `session.chat()`, `AgentChat` and `AgentSessionState` read Stream Chat through a small client of the package's own, so an app no longer needs `stream-chat`, nor to import `@stream-io/stream-agents/chat` for its side effect. The client keeps its socket up (pings, a fresh token when one expires, redialling with backoff, at once when the network or the app comes back) and reads each channel on screen again after a reconnect. `session.chat()` hands out its `ChatChannel`, typed with `ChatChannel`, `ChatChannelState` and `ChatMessage`. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))

  An app that shows Stream Chat itself keeps handing its `StreamChat` to `client.use({ chat })`, so there is one socket. Breaking: that client has to be stream-chat 10; stream-chat 9 is no longer supported, and the `stream-chat` peer range is now `^10.0.2`.

  `NetworkSource` takes an optional `subscribeForeground`, for a runtime that can say when the app comes back to the foreground.

### Performance Improvements

- `use-sync-external-store` is no longer a peer dependency. `useStateStore` from `@stream-io/stream-agents/react` now runs on React's own `useSyncExternalStore` and also renders on the server. ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([868af20](https://github.com/GetStream/stream-agents-js/commit/868af20ca0e5e29400f626cf738e403e97b7efb3))

### Other Changes

- A shorter README: install, a server and a browser quick start, the entry points, and links to the Stream Agents docs for everything else. ([#4](https://github.com/GetStream/stream-agents-js/pull/4)) ([77b4675](https://github.com/GetStream/stream-agents-js/commit/77b4675814dd3e61a88e63f98b46b8a6cdac5368))

## 0.9.2

### Patch Changes

- [#3](https://github.com/GetStream/stream-agents-js/pull/3) [`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f) Thanks [@oliverlaz](https://github.com/oliverlaz)! - Rename `Client` to `StreamAgents` and `ClientOptions` to `StreamAgentsOptions`, in line with the other Stream Agents SDKs. Replace `new Client(...)` with `new StreamAgents(...)`; nothing else changes.
