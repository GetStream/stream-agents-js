---
'@stream-io/stream-agents-react': minor
'@stream-io/stream-agents-react-native': minor
'@stream-io/stream-agents': minor
---

Starters, pictures and failures follow the Agent design.

- **Starter cards.** Starters can be cards. `suggestions` takes a `Suggestion` (`{ title, description?, icon?, prompt? }`) as well as a string, and `suggestionCard` reads either kind. On the web, `SuggestionsView` shows them as a stack of cards: the front card asks its prompt and up to two more peek out beneath it. Arrows, or the arrow keys, bring the next card forward. The React Native view shows a card's title and asks its prompt. Breaking for a custom `SuggestionsView` slot: its `suggestions` may now hold cards as well as strings, so read each with `suggestionCard`.
- **Pictures in the bubble.** Pictures sent with text now show inside the person's bubble, above the text. A click on a picture opens it full size in the new `AttachmentLightbox`; a modified click still opens the link.
- **Failed tool calls.** A failed tool call says "Didn't complete", with the raw error behind "Details".
- **Spend limits.** A session that a spend limit refused (402 `spend_limit_reached` or `system_limit_reached`) says "Usage limit reached" instead of the router's message. The new strings are `outOfCreditTitle` and `outOfCreditMessage`.
- **Headings.** Markdown headings in replies are smaller: h1 18px, h2 and below 16px.
