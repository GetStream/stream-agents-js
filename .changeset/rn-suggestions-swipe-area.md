---
'@stream-io/stream-agents-react-native': patch
---

A swipe up anywhere in an empty conversation opens the starters, not only one on their cards. A tap around the cards still hides the keyboard, and the buttons of an `EmptyView` still work. On iOS a swipe that starts on your own `EmptyView` goes to it: give the parts that take no touches `pointerEvents: 'none'` to let it through.
