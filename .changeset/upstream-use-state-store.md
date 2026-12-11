---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

`useStateStore` from `@stream-io/stream-agents/react` is now `@stream-io/state-store`'s own hook (1.4.1), re-exported as before. It still needs no `use-sync-external-store`, and is the same hook an app gets from `@stream-io/state-store/react-bindings`.
