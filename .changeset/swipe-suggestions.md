---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react-native': patch
---

The React Native starters follow the updated design. A swipe up on the stack opens the cards into their list, following the finger, and goes on to scroll it once they are open. Pulling down from the top of the list takes them back. The list sits right under the greeting and scrolls with it.

- Breaking: a card's `actionTitle` button puts its prompt in the composer, as the card does, rather than asking it at once. `SuggestionCardDeck` no longer takes `onSuggestionSend`, `isExpanded` and `onExpandedChange`, and the `SuggestionContent` slot no longer takes `onSend`: call `onPick` from its button.
- Breaking: the `TopBar` slot no longer takes `suggestionsOpen` and `closeSuggestions`.
- Breaking: `SuggestionCardDeck` needs `GestureHandlerRootView` above it, which the setup guide already asks for.
- `AgentSessionView` hides the starters while the composer holds something and offers them again once it is empty. `useStarters` does the same for a `SuggestionCardDeck` of your own.
- The composer of `AgentSessionView` floats over the bottom of the list, so the messages and the starters scroll under it.
