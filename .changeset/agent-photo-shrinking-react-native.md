---
'@stream-io/stream-agents-react-native': patch
---

The composer's photos are shrunk natively, the same way in Expo and React Native CLI apps. A new `StreamAgentsPhotos` module turns each picked photo into a JPEG of at most 1280 pixels a side at a quality of 0.7, upright, with transparent areas painted white and no metadata, before it is sent. Before, `expo-image-picker` sent photos at full size, so a message with one or two photos could go over the router's 1 MiB limit. `react-native-image-picker` and `expo-image-picker` now hand back photos as they were picked. An app needs a native rebuild to get the module; until then photos are sent as they are.
