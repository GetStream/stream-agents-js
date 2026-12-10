# @stream-io/stream-agents-react-native

## 0.9.3 ([compare](https://github.com/GetStream/stream-agents-js/compare/%40stream-io%2Fstream-agents-react-native%400.9.2...%40stream-io%2Fstream-agents-react-native%400.9.3)) (2026-12-10)

### ⚠ BREAKING CHANGES

- iOS: an app without Stream Video's WebRTC no longer shows "Module provider StreamAgentsCameraFrames cannot be found in the runtime" on launch in a debug build. The camera frames module is left out of such apps, so codegen no longer names it as a module provider; React Native finds it by its registered name when it is compiled in. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))
- `stream-chat` is no longer a peer dependency: the conversation is read through `@stream-io/stream-agents`'s own chat client. A socket the device dropped while the app was in the background is dialled again as soon as the app comes back to the foreground. ([#7](https://github.com/GetStream/stream-agents-js/pull/7)) ([89d9c5b](https://github.com/GetStream/stream-agents-js/commit/89d9c5baa7e8f7821877bec34432f5c32bcce989))

### Performance Improvements

- `use-sync-external-store` is no longer a peer dependency. `useStateStore` from `@stream-io/stream-agents/react` now runs on React's own `useSyncExternalStore` and also renders on the server. ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([868af20](https://github.com/GetStream/stream-agents-js/commit/868af20ca0e5e29400f626cf738e403e97b7efb3))

### Dependencies

- **@stream-io/stream-agents** upgraded to 0.9.3 ([#4](https://github.com/GetStream/stream-agents-js/pull/4)) ([#6](https://github.com/GetStream/stream-agents-js/pull/6)) ([#7](https://github.com/GetStream/stream-agents-js/pull/7))

## 0.9.2

### Patch Changes

- [#3](https://github.com/GetStream/stream-agents-js/pull/3) [`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f) Thanks [@oliverlaz](https://github.com/oliverlaz)! - The README creates the client as `new StreamAgents(...)`, the core's new name for `Client`.
- Updated dependencies [[`f3d371d`](https://github.com/GetStream/stream-agents-js/commit/f3d371dd93a9ce2d3dfa34541754c37d6b04b94f)]:
  - @stream-io/stream-agents@0.9.2
