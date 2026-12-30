import type { AIToolAuthorization } from '@stream-io/stream-agents/chat';
import { toolAuthorizationOutcome } from '@stream-io/stream-agents/react';

import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ToolCard, ToolCardButton } from './ToolCard';

export type ToolAuthorizationCardProps = {
  readonly authorization: AIToolAuthorization;
  /** Starts the sign-in, or starts it again once it expired or failed (`canRetry`). */
  readonly onConnect: () => void;
  /** Turns the sign-in down, or dismisses one to try again. No Not now without it. */
  readonly onDecline?: (() => void) | undefined;
};

/**
 * Asks the person to sign in at the provider a connector's call needs, such as "Connect Linear",
 * with a Not now and a Connect button. One that expired or failed says so and offers to try again
 * (`canRetry`). Once the sign-in is over for good it says how it ended.
 */
export const ToolAuthorizationCard = ({
  authorization,
  onConnect,
  onDecline,
}: ToolAuthorizationCardProps) => {
  const { t } = useAgentTranslation();
  const { colors, messageParts } = useAgentTheme();
  const { Lock } = useAIIcons();
  const card = messageParts?.authorizationCard;
  const { canRetry, isSending: busy, status } = authorization;
  const isOpen = status === undefined && !canRetry;
  const endedWell = status === 'connected' || status === 'declined';
  const message = canRetry
    ? status === 'expired'
      ? t(
          'toolCall.authorization.expiredTryAgain.text',
          'The sign-in expired. Try again to connect.',
        )
      : t(
          'toolCall.authorization.failedTryAgain.text',
          "The sign-in didn't complete. Try again to connect.",
        )
    : authorization.message;
  return (
    <ToolCard
      actions={
        isOpen || canRetry ? (
          <>
            {onDecline ? (
              <ToolCardButton
                disabled={busy}
                label={
                  authorization.declineTitle ??
                  t('toolCall.authorization.notNow.label', 'Not now')
                }
                onPress={onDecline}
                style={card?.declineButton}
                textStyle={card?.declineButtonText}
              />
            ) : null}
            {canRetry ? (
              <ToolCardButton
                disabled={busy}
                label={t('common.tryAgain.label', 'Try again')}
                onPress={onConnect}
                style={card?.declineButton}
                textStyle={card?.declineButtonText}
              />
            ) : (
              <ToolCardButton
                disabled={busy || !authorization.url}
                label={
                  busy
                    ? t(
                        'toolCall.authorization.connecting.label',
                        'Connecting…',
                      )
                    : (authorization.connectTitle ??
                      t('toolCall.authorization.connect.label', 'Connect'))
                }
                onPress={onConnect}
                primary
                style={card?.connectButton}
                textStyle={card?.connectButtonText}
              />
            )}
          </>
        ) : null
      }
      busy={busy}
      failure={
        isOpen && authorization.failed
          ? t(
              'toolCall.authorization.couldntOpen.error',
              "The sign-in couldn't be opened. Try again.",
            )
          : undefined
      }
      icon={
        <Lock
          color={
            isOpen || endedWell ? colors.accentPrimary : colors.accentError
          }
          size={20}
        />
      }
      lines={message ? [message] : []}
      outcome={
        canRetry ? undefined : toolAuthorizationOutcome(authorization, t)
      }
      style={card}
      testID="ai-tool-authorization-card"
      title={
        canRetry
          ? t('toolCall.authorization.failed.title', 'Sign-in failed')
          : authorization.title
      }
    />
  );
};
