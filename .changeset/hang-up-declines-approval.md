---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Hanging up declines the tool's question the call shows, on a call screen of your own too: `voice.hangUp()` sends the answer before it leaves the call, so nothing runs that nobody allowed. A question the chat asked, before the call or once it was lost, is no longer declined by `VoiceView` and `VoiceCallBar`: it stays in the chat to answer. So does one still asked when the call ends without the person hanging up: when it is lost, when the agent leaves it, and when `voice.close()` leaves it, such as with the screen.
