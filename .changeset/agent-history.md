---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
---

Add a conversation history sidebar to the React SDK: an agent's past conversations, pinned first and then by day, to search, open, pin, rename and delete.

- **`AgentHistoryView`** is the sidebar: its title and close button, New chat, a search, the conversations, and a `footer` of your own under them. Tell it which conversation is open with `selectedId`; it calls `onOpen` for a pick of another one, and `onNewChat` for New chat and once the open conversation is deleted. It works with a keyboard and a screen reader, in both themes and from right to left. Its words are new `history.*` translation keys.
- **`AgentHistoryLayout`** puts the sidebar beside the conversation, or over it where the layout is less than 1024px wide. `AgentHistoryToggle` is the button that opens it, for your header, and `useAgentHistoryLayout()` gives `isOpen`, `isOverlay` and `toggle` to anything inside.
- **Shortcuts and remembering are the app's.** The layout has no keyboard shortcut and stores nothing: call `toggle` from a listener of yours, and keep what `onOpenChange` says for the next `defaultOpen`.
- **`AgentHistoryState`**, from `@stream-io/stream-agents`, is the list without a view, for one of your own. It reads a page at a time (`loadMore`) and reads again (`reload`). `rename`, `setPinned` and `delete` show at once and are undone if refused. `historyGroups(items)`, from `@stream-io/stream-agents/react`, groups its conversations as the sidebar does.
- **`createList({ query, filter })`** of that state makes a separate `AgentHistoryList` of what a search finds, what a filter leaves, or both. The state goes on listing every conversation, and any number of lists can be open at once, such as for tabs. A rename, a pin or a delete shows in all of them. `useAgentHistoryList(history, { query, filter })` makes one for as long as the component is mounted, and the `list` prop of `AgentHistoryView` shows it. With `reloadsWithHistory: true` a list is read again each time the history is, as when a reply ends.
- **`useAgentHistoryState(agent, { conversation })`**, from `@stream-io/stream-agents/react` or `@stream-io/stream-agents-react`, makes that state for as long as the component is mounted, and reads the list again as each reply of `conversation` ends, and until a new one has its title.
