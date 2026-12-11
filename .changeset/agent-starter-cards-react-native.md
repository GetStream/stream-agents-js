---
'@stream-io/stream-agents-react-native': patch
---

The starters of an empty conversation follow the Agent design, as cards:

- **Stack.** `SuggestionsView` shows the starters under the greeting as a stack of cards, the front one with the next two peeking out beneath it. A card shows its `icon` in a tile, its `title` and its `description`, when given. Before, they were a row of chips above the composer.
- **List.** A tap on the stack opens the list of them all over the conversation, scrolling under the composer. Each card moves from its place in the stack to its place in the list, growing to show all of itself, and closing moves them back. `SuggestionsView` takes `open` and `onOpenChange`, to close the list from outside. A lone starter is picked from the stack.
- **Picking one.** Picking a starter moves its card above the composer as the others fade, and hands on what it asks. `AgentSessionView` puts it in the composer and raises the keyboard, to send as it is or change first, rather than asking it at once.
- **Closing.** `TopBar` gets `suggestionsOpen` and `closeSuggestions`, for the close button the design puts in the bar's leading button. Closing stacks the starters again and takes a picked prompt that wasn't changed out of the composer.
- **Where they show.** `MessageList` takes `suggestionsView`, shown under `EmptyView` while the conversation is empty. `AgentSessionView` no longer hands the starters to the composer's `header`.
- **Composer focus.** `MessageComposerState.focus()` puts the cursor in the composer showing it.
- **Theme.** `suggestions` takes the design's `background`, `border`, `title`, `description` and `iconBackground`, and styles for the `stack`, `list`, `card`, `iconTile`, `titleText` and `descriptionText`. Its `text`, `container`, `content`, `item` and `itemText` are gone.
- **Types.** `Suggestion`, `SuggestionItem` and `suggestionCard` are exported.
