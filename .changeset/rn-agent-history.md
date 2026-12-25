---
'@stream-io/stream-agents-react-native': patch
---

Add the conversation history to the React Native SDK: an agent's past conversations, pinned first and then by day, to search, open, pin, rename and delete.

- **`AgentHistoryView`** is the content of your app's drawer: its title, New chat, a search, the conversations, and a `footer` of your own under them. It has the props of the React SDK's view. It calls `onOpen` for every pick, the open conversation's too, so the drawer can close.
- **`AgentHistoryMenuButton`** goes in the header of the conversation and opens its menu: Pin, Rename and Delete. It shows nothing for a new conversation. A refused change is undone, with an alert.
- **`AgentHistoryToggle`** is the button that opens the drawer, for the same header.
- `useAgentHistoryState`, `useAgentHistoryList`, `historyGroups`, `AgentHistoryState` and their types are exported here too.
- The views take their styles from the new `history` part of the theme and their icons from `useAIIcons`. Their words are the `history.*` translation keys.
