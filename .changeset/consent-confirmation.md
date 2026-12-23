---
'@stream-io/stream-agents': patch
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

Connector sign-ins work when the app policy sets `require_consent_confirmation`. The router then holds a sign-in that comes back to an app's own scheme, or to a loopback http page, until the app confirms it. `AgentSessionState` does that by itself with `popupSignIn` or `authSessionSignIn`, and only for the sign-in it opened: a link that carries another one's confirmation is ignored. Update the app before you turn the setting on, or its sign-ins expire unconfirmed.

For a sign-in you open yourself, such as the one a `connector_scope_required` event asks for, the new `session.confirmConsent(launchUrl, confirmation)` confirms it and says how it ended. The new `consent_confirmed` event tells everyone who follows the session. A `signIn` of your own can resolve with the `authorizationId` and `confirmationCode` that `readConnectorSignInResult` now reads from the return URL.

Breaking for TypeScript: `popupSignIn` and `authSessionSignIn` can resolve with that confirmation, a `ConsentConfirmation`, rather than only a boolean, so code that calls them itself has to check for it. `ConnectorSignInResult` has the matching `awaiting_confirmation` status.
