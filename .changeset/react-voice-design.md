---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

React: voice calls follow the new design.

- `VoiceView` shows who the person talks to (`title`, "Assistant" by default) and how long the call has lasted, captions that also say when it is connecting, thinking or muted, and a tool's question under the glow. Pass `onOpenChat` for a chat button: when the agent puts something in the chat that needs an answer, the call says so and the button counts it. `onClose` is called once the call is over: hung up, left by the agent, or lost. A call that could not be joined stays on the screen, with the reason and a button to retry, on React Native too. Muting works while the call connects, and hanging up declines what a tool still asks.
- `VoiceCallBar` is the call over the chat, with its time, mute and hang up. Show it as `AgentSessionView`'s `TopBar`.
- A call leaves a line in the conversation: how long it lasted, or that it failed or was cancelled. The router keeps no record of calls, so the lines go once the conversation closes. `VoiceCallStatus` is their slot, and `state.voiceCalls` has them.
- `AgentSessionView` and `MessageList` take a `revealTurnId`, to open the conversation at one of the agent's turns, such as what a call has waiting in the chat. A message has its turns as `turnIds`.
- `useVoicePermission` says what the microphone is for before the browser asks for it, in a dialog over the page.
- The composer's voice and dictation buttons are disabled while a call is up. Dictation under way as a call starts stops, and its words are kept. `state.voiceCalls` says whether one is up, as `isLive`.
- `hangUpCall`, `whenCallEnds`, `callTimeOf` and `useCallTime` in `@stream-io/stream-agents/react` are for a call's views of your own, on the web and React Native.

What changes for an app that has `VoiceView` already:

- It has a header by default. `viewFactory={{ TopBar: () => null }}` removes it. The `TopBar` slot now gets `title`, `isConnecting` and `joinedAt`.
- What the call is doing is in the captions, no longer under the glow, which keeps its color while the person talks. `listeningColors={DEFAULT_LISTENING_COLORS}` brings the red back.
- `VoiceCaptions` takes `status`, the words to show while nobody is captioned, in place of `isMuted`.
- The camera's preview is in the top corner, where it doesn't cover a tool's question, on React Native too. On the web it is larger, and in the camera's own shape.
- In a browser, the camera stays on while the page is hidden, such as behind another tab or window. Before, it went off and stayed off.
