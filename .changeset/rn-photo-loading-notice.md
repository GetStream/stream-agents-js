---
'@stream-io/stream-agents-react-native': patch
---

The composer no longer shows "Sending is paused until photos finish loading." above it each time photos are added. Each photo's own spinner says it is loading, and sending still waits for it. The `composer.photos.loading.error` text is gone.
