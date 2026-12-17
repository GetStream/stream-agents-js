---
'@stream-io/stream-agents': patch
---

The audio-only call client no longer throws when a long leave reason would overflow the WebSocket close frame (it is cut to 123 bytes; the SFU's leave request still carries it whole), and a `join()` asked for while another is under way gets that join's promise instead of running the audio session and microphone steps twice.
