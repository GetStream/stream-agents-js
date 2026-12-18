---
'@stream-io/stream-agents': patch
---

Adds the audio-only call client behind voice calls without Stream Video: it joins the call through the coordinator, connects to the SFU and publishes the microphone, and handles reconnects (rejoin, migration, going offline and back), mute state and call stats the way the Stream Video SDK does. It is not exported yet; a later release wires it into `@stream-io/stream-agents/voice`. Adds `sdp-transform` as a dependency.
