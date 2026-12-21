---
'@stream-io/stream-agents-react-native': patch
---

The message list keeps the room for the composer as its scroll inset instead of padding under the last row, so the keyboard-aware list counts it in with the keyboard. When the composer grows at the end of a conversation, the list no longer also scrolls to the end itself, which could scroll it back down behind the keyboard while the keyboard opened.

On iOS, the composer now grows to two rows just after the keyboard starts to open rather than the moment the text is focused, and goes back to one row just after the keyboard starts to close. The render on focus or blur could land just as the keyboard started moving and keep the list and the composer from following it, so they jumped instead of sliding with the keyboard.
