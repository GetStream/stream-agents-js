---
'@stream-io/stream-agents-react-native': patch
'@stream-io/stream-agents': patch
---

Voice calls follow the new design, and the person can go back to the chat while the call goes on.

- `VoiceView` shows who the person talks to and how long the call has lasted, captions that also say when it is connecting, thinking or muted, and a tool's question under the glow. Pass `onOpenChat` for a chat button: when the agent puts something in the chat that needs an answer, such as options, the call says so and the button counts it. `onClose` is called once the call is over: hung up, left by the agent, or lost. `title` names the agent.
- `VoiceCallBar` is the call over the chat, with its time, mute and hang up. Show it as `AgentSessionView`'s `TopBar`: with `isVisible` false while the call's screen is open, it closes smoothly, and the messages move along.
- `useVoicePermission` asks for the microphone over the chat before the first call.
- A call leaves a line in the conversation: how long it lasted, or that it failed or was cancelled. The router keeps no record of calls, so the lines go once the conversation closes. `VoiceCallStatus` is their slot, and `state.voiceCalls` has them.
- The composer's voice button is disabled while a call is up.
- `voice.state` has `joinedAt` and `waitingInChat`, and `voice.markChatSeen()` says that the chat was opened. Muting works while the call connects, and the microphone is then never turned on. Hanging up declines what a tool still asks.
- "Listening" shows under the glow only while the person talks, in `DEFAULT_LISTENING_COLORS` as before. What else the call is doing is in the captions, and the styles are in the theme's `voice`.
- The captions show the person's words as they say them, for a session opened with `interim: true`, and "Thinking..." as soon as they stop. A reply spoken on a call is finished once it is written, during the call and after: "Thinking..." and Stop no longer stay under it.
- Android: hanging up no longer freezes the screen while the phone closes the microphone.
