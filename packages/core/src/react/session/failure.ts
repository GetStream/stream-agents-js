import type { AgentSessionStateValue } from '../../agent-session-state.js';
import { RouterError } from '../../errors/router-error.js';
import type { CoreTFunction } from '../i18n/types.js';

/** Why a session could not be opened: `SessionConnectionState` when it is `failed`. */
export type SessionFailure = Extract<
  AgentSessionStateValue['connection'],
  { kind: 'failed' }
>;

/** The codes of a spend limit that refused the session: the customer's own, or Stream's. */
const SPEND_LIMIT_CODES: readonly (string | undefined)[] = [
  'spend_limit_reached',
  'system_limit_reached',
];

/** Whether the session failed because a spend limit refused it: a 402 from the router. */
const isOutOfCredit = (cause: unknown) =>
  cause instanceof RouterError &&
  (cause.status === 402 || SPEND_LIMIT_CODES.includes(cause.code));

/**
 * What a failed session says: offline, out of credit (a spend limit refused it), or why it could
 * not connect, as the title and the message under it.
 */
export const sessionFailureText = (
  failure: SessionFailure,
  t: CoreTFunction,
): { readonly title: string; readonly message: string } =>
  failure.isOffline
    ? {
        message: t(
          'session.offline.description',
          'Check your connection and try again.',
        ),
        title: t('session.offline.title', "You're offline"),
      }
    : isOutOfCredit(failure.cause)
      ? {
          message: t(
            'session.outOfCredit.description',
            "This app has used all the agent time it's allowed for now. Try again later.",
          ),
          title: t('session.outOfCredit.title', 'Usage limit reached'),
        }
      : {
          message: failure.message,
          title: t('session.connectionFailed.title', "Couldn't connect"),
        };
