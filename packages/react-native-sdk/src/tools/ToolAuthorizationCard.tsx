import type { AIToolAuthorization } from '@stream-io/stream-agents/chat';
import { toolAuthorizationOutcome } from '@stream-io/stream-agents/react';

import { useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme/context';
import { ToolCard, ToolCardButton } from './ToolCard';

export type ToolAuthorizationCardProps = {
  readonly authorization: AIToolAuthorization;
  readonly onConnect: () => void;
  readonly onDecline: () => void;
};

/**
 * Asks the person to sign in at the provider a connector's call needs, such as "Connect Linear",
 * with a Connect and a Not now button. Once the sign-in is over it says how it ended (connected,
 * declined, expired or failed).
 */
export const ToolAuthorizationCard = ({
  authorization,
  onConnect,
  onDecline,
}: ToolAuthorizationCardProps) => {
  const { t } = useAgentTranslation();
  const card = useAgentTheme().messageParts?.authorizationCard;
  const busy = authorization.isSending;
  return (
    <ToolCard
      actions={
        authorization.status === undefined ? (
          <>
            <ToolCardButton
              disabled={busy || !authorization.url}
              label={
                busy
                  ? t('toolCall.authorization.connecting.label', 'Connecting…')
                  : (authorization.connectTitle ??
                    t('toolCall.authorization.connect.label', 'Connect'))
              }
              onPress={onConnect}
              primary
              style={card?.connectButton}
              textStyle={card?.connectButtonText}
            />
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
          </>
        ) : null
      }
      busy={busy}
      failure={
        authorization.failed
          ? t(
              'toolCall.authorization.couldntOpen.error',
              "The sign-in couldn't be opened. Try again.",
            )
          : undefined
      }
      lines={authorization.message ? [authorization.message] : []}
      outcome={toolAuthorizationOutcome(authorization, t)}
      style={card}
      testID="ai-tool-authorization-card"
      title={authorization.title}
    />
  );
};
