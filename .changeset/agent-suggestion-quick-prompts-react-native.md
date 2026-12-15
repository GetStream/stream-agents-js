---
'@stream-io/stream-agents-react-native': patch
'@stream-io/stream-agents': patch
---

Quick prompt buttons on the starter cards, and the card deck named as in the Swift SDK:

- **Quick prompts.** A `Suggestion` takes an `actionTitle`, such as "Check my calendar". In the list, its card shows a button with that title, which asks the card's prompt at once without going through the composer, with the reasoning effort chosen in the composer. A tap on the rest of the card still puts the prompt in the composer. `AgentSessionView` sends it; a deck of your own takes `onSuggestionSend`. Once a card is picked, its button is gone.
- **Screen readers.** On a card with a button, the card's text and the button are two separate stops.
- **Breaking: `SuggestionsView` is now `SuggestionCardDeck`.** `SuggestionsViewProps` is now `SuggestionCardDeckProps`, `open` is now `isExpanded` and `onOpenChange` is now `onExpandedChange`. The component factory slot keeps its name, `SuggestionsView`.
- **Core.** `Suggestion` takes an optional `id`, which keys its card when given.
- **Tokens.** `buttonSecondaryBorder` and `buttonSecondaryText` are synced, and the theme's `suggestions` takes `actionBorder`, `actionTitle`, `action` and `actionTitleText`.
