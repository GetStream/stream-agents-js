---
'@stream-io/stream-agents-react-native': patch
---

Voice glow: compute the values that are the same for every pixel once per frame instead of once per pixel, so the glow keeps the same look and stays smooth on low-end Android.
