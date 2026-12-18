---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Breaking change: sending now keeps the entire draft if a photo is still loading or cannot be converted. React Native image converters must return one image per attachment. Retry sending or remove the failed photo. Leaving the screen cancels a pending send.
