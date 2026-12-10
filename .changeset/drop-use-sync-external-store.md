---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

`use-sync-external-store` is no longer a peer dependency. `useStateStore` from `@stream-io/stream-agents/react` now runs on React's own `useSyncExternalStore` and also renders on the server.
