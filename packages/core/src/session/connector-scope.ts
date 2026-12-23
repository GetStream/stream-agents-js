import { text } from '../socket/fields.js';
import type { SessionEvent } from './types.js';

/**
 * A connector tool call the provider refused because the person's own connection lacks access
 * it asked for, and the step-up consent the router began for it. The old grant keeps working
 * until the step-up succeeds, and the same call works afterwards in the same session.
 *
 * A page finishes it as it does any consent: it opens `launchUrl` in a popup from a page of the
 * session's `return_url` origin and posts it `handoffToken`. A native app, such as one in React
 * Native, whose session was opened with a `return_url` in its own scheme opens `authorizationUrl`
 * in its web authentication session with that scheme as the callback instead, and the router
 * carries the consent back to the app. In a session opened with no `return_url`, the launch page
 * waits for a page of the dashboard to hand it the token, so neither can finish it.
 *
 * A consent that comes back with the status `awaiting_confirmation` is not saved yet: give what
 * confirms it to `session.confirmConsent`, with the page that was opened.
 */
export interface ConnectorScopeRequired {
  /** The binding's alias. */
  readonly name: string;
  readonly connectorId: string;
  readonly connectionId: string;
  /** What the provider asked for, empty for a claims challenge. */
  readonly scopes: readonly string[];
  readonly authorizationId: string;
  readonly launchUrl: string;
  readonly handoffToken: string;
  /**
   * What a native app opens to grant it: `launchUrl` with `handoffToken` in its fragment, which no
   * server and no Referer sees. Empty when the event named no launch page.
   */
  readonly authorizationUrl: string;
  /** When the consent stops being offered, if the router said. */
  readonly expiresAt?: Date;
}

/** The step-up a `connector_scope_required` event asks for, or undefined for any other event. */
export function connectorScopeRequiredOf(
  event: SessionEvent,
): ConnectorScopeRequired | undefined {
  if (event.kind !== 'connector_scope_required') {
    return undefined;
  }
  const { frame } = event;
  const scopes = Array.isArray(frame['scopes'])
    ? frame['scopes'].filter(
        (scope): scope is string => typeof scope === 'string',
      )
    : [];
  const expires = Date.parse(text(frame, 'expires_at'));
  const launchUrl = text(frame, 'launch_url');
  const handoffToken = text(frame, 'handoff_token');
  return {
    name: text(frame, 'name'),
    connectorId: text(frame, 'connector_id'),
    connectionId: text(frame, 'connection_id'),
    scopes,
    authorizationId: text(frame, 'authorization_id'),
    launchUrl,
    handoffToken,
    authorizationUrl:
      launchUrl && handoffToken
        ? `${launchUrl}#handoff_token=${handoffToken}`
        : '',
    ...(Number.isFinite(expires) ? { expiresAt: new Date(expires) } : {}),
  };
}
