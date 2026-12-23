---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Peer dependency ranges now stop at the next major version: `react` (and `react-dom` for `@stream-io/stream-agents-react`) accepts 18 and 19 (19 only on React Native), and `@stream-io/react-native-webrtc` accepts 156.x. A future major of these peers is no longer accepted until it has been tested.
