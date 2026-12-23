---
'@stream-io/stream-agents-react-native': patch
---

Android camera: each kept frame is now turned and scaled on the camera's raw data and encoded to JPEG once, instead of being encoded, decoded and encoded again. That cuts the work per frame from about 39 ms to about 10 ms on a low-end phone.
