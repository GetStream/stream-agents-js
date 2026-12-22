---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

The React Native chat follows the updated design: a blue message bubble, new heading and list spacing in replies, a lighter reasoning block, and tool calls, approvals and sign-ins shown as cards. A sign-in that failed or expired can now be dismissed as well as retried, and the button back to the latest message no longer shows over empty space.

- Breaking: the person's bubble takes its colours from `messageBubbleBgOutgoing` and `messageBubbleTextOutgoing` rather than `backgroundCoreSurfaceDefault` and `textPrimary`, and the Markdown style `paragraphCenter` is gone.
- `declineToolAuthorization` also dismisses a sign-in that failed or expired, on this device.
- Durations under ten seconds show tenths, such as "1.2s", in the React views too.
