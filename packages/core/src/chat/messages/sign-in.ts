import type { AIMessage } from '../../agent-session-state.js';

/**
 * The page to sign in at for call `id`, with its handoff token in its fragment, as the newest of
 * `messages` that asks the person to sign in for it shows it, or undefined when none does. Read
 * from the replies themselves, never from a card: a card is the app's to hand over.
 */
export function signInPageOf(
  messages: readonly AIMessage[],
  id: string,
): string | undefined {
  for (let at = messages.length - 1; at >= 0; at--) {
    for (const part of messages[at]!.parts) {
      if (
        part.type === 'tool' &&
        part.call.id === id &&
        part.call.status === 'awaiting_authorization' &&
        part.call.authorization?.url
      ) {
        return part.call.authorization.url;
      }
    }
  }
  return undefined;
}

/**
 * `url` with `handoffToken` in its fragment, which no server and no Referer sees: what a native
 * app's web authentication session opens as it is, and what a page's popup reads the token from
 * to post it to the launch page once that asks.
 */
export function launchUrlOf(
  url: string,
  handoffToken: string | undefined,
): string {
  if (!handoffToken) {
    return url;
  }
  const hash = url.indexOf('#');
  // The page reads its fragment as form parameters, where `+` is a space and `&` and `=` part
  // them, so the token is percent-encoded.
  return `${hash < 0 ? url : url.slice(0, hash)}#handoff_token=${encodeURIComponent(handoffToken)}`;
}

/** A web page's address, or undefined for anything that is not an `http` or `https` one with a host. */
export function webPage(link: string | undefined): string | undefined {
  if (!link) {
    return undefined;
  }
  try {
    const url = new URL(link);
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.host !== ''
      ? link
      : undefined;
  } catch {
    return undefined;
  }
}
