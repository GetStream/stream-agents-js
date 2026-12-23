import {
  type ConsentConfirmation,
  ConnectorSignInError,
  readConnectorSignInResult,
} from '@stream-io/stream-agents/react';

import NativeStreamAgentsAgent from '../native-specs/NativeStreamAgentsAgent';

// A connector's sign-in in the platform's web authentication session, for `AgentSessionState`'s
// `signIn`: the counterpart of iOS's `AIWebAuthentication.signIn`, and of `popupSignIn` on the web.
//
// The state hands over the router's launch page with the handoff token in its fragment, which no
// server sees, and the session opens it as it is (`ASWebAuthenticationSession` on iOS, an Auth Tab
// or a Custom Tab on Android). The page goes to the provider, which sends the person back through
// the router to the session's return URL, on this app's scheme, with how it ended in the query.

export type AuthSessionSignInOptions = {
  /**
   * Your app's own URL scheme in reverse domain form, such as `com.example.app`: the router takes
   * no scheme without a dot. It is the scheme of the return URL your sessions give their sign-ins
   * (`returnUrl`), which the sign-in comes back to. Written as a URL's start, such as
   * `com.example.app://`, it is read as `com.example.app`.
   */
  readonly callbackScheme: string;
};

/**
 * Opens a connector's sign-in in the platform's web authentication session and says whether the
 * person signed in: give it to `AgentSessionState.create` as `signIn`, with the sessions'
 * `returnUrl` on `callbackScheme`. The router takes that URL only when the app policy lists it in
 * `allowed_return_urls`.
 *
 * ```ts
 * const state = AgentSessionState.create(agent, {
 *   session: { returnUrl: 'com.example.app:/signed-in' },
 *   signIn: authSessionSignIn({ callbackScheme: 'com.example.app' }),
 * });
 * ```
 *
 * It resolves `true` when the return URL says the account is connected, and `false` when the
 * person closed the sign-in or it ended otherwise, so the card offers it again. It rejects with a
 * `ConnectorSignInError` when the sign-in couldn't be opened.
 *
 * When the app policy sets `require_consent_confirmation`, it resolves with what confirms the
 * sign-in instead: nothing is saved until then. The state confirms it on its session. For a
 * sign-in you open yourself, give it to `session.confirmConsent` with the page you opened.
 */
export const authSessionSignIn = ({
  callbackScheme: written,
}: AuthSessionSignInOptions): ((
  url: string,
) => Promise<boolean | ConsentConfirmation>) => {
  // The scheme alone, as iOS's web authentication session takes it: `com.example.app://` would
  // never match the return URL there, or be refused.
  const callbackScheme = written.trim().replace(/:\/*$/, '');
  return async (url: string) => {
    if (!NativeStreamAgentsAgent) throw new ConnectorSignInError('unavailable');
    let returned: string;
    try {
      returned = await NativeStreamAgentsAgent.openAuthSession(
        url,
        callbackScheme,
      );
    } catch (error) {
      throw new ConnectorSignInError(
        'failed',
        error instanceof Error ? error.message : undefined,
      );
    }
    // Nothing comes back when the person closed the sheet or the tab.
    if (returned === '') return false;
    const result = readConnectorSignInResult(returned);
    if (result?.status === 'awaiting_confirmation') {
      const { authorizationId, confirmationCode } = result;
      return { authorizationId, confirmationCode };
    }
    return result?.status === 'connected';
  };
};
