---
'@stream-io/stream-agents': patch
---

Keep requests, retries, and session handles tied to the account that started them. Switching accounts or signing out now rejects pending requests and stale handles with a ConfigurationError. A token refresh for the same user keeps the session active.
