---
'@stream-io/stream-agents-react-native': patch
---

A swipe up anywhere in an empty conversation opens the starters, not only one on their cards. A tap around the cards still hides the keyboard, and the buttons of an `EmptyView` still work. A swipe that starts on your own `EmptyView` goes to it: put `pointerEvents="none"` on a `View` around the parts that take no touches to let it through. On a `Text` it has no effect on Android.
