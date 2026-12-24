---
'@stream-io/stream-agents-react-native': patch
---

`ToolAuthorizationCard`'s `onDecline` is optional: without it, the card has no "Not now". A `ToolCallsPanel` given `onRetryAuthorization` but no `onDeclineAuthorization` shows a sign-in to retry that way.
