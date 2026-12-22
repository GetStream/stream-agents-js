---
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

The conversation follows the reviewed Agent Chat designs more closely. On web, a question's bubble is tighter, at most 400px wide, with a square corner at its end. A reply's text and lists take a 20px line, its headings are 16px (`h1`, `h2`) and 14px, and there is more room between a question and its answer. The thinking's header is semibold with a sparkle, its thoughts hang off a stronger bar, and the button down to the latest message has a shadow.

On both platforms that button is now labeled "Scroll to bottom" rather than "Scroll to latest". The translation key, `session.messageList.scrollToLatest.accessibilityLabel`, is unchanged.
