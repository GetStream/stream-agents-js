import type { AIToolAuthorization } from '@stream-io/stream-agents/chat';
import { toolAuthorizationOutcome } from '@stream-io/stream-agents/react';

import { IconLoading } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type ToolAuthorizationCardProps = {
  readonly authorization: AIToolAuthorization;
  readonly onConnect: () => void;
  readonly onDecline: () => void;
  readonly className?: string | undefined;
};

/**
 * Asks the person to sign in at the provider a connector's call needs, such as "Connect Linear",
 * with a Connect and a Not now button. Once the sign-in is over it says how it ended.
 */
export const ToolAuthorizationCard = ({
  authorization,
  className,
  onConnect,
  onDecline,
}: ToolAuthorizationCardProps) => {
  const { t } = useAgentTranslation();
  const open = authorization.status === undefined;
  const outcome = toolAuthorizationOutcome(authorization, t);
  return (
    <div
      aria-busy={authorization.isSending}
      className={cx(
        'str-agents__tool-authorization-card',
        authorization.status &&
          `str-agents__tool-authorization-card--${authorization.status}`,
        className,
      )}
      role="group"
    >
      <div className="str-agents__tool-approval-card__text">
        <div className="str-agents__tool-approval-card__title">
          {authorization.title}
        </div>
        {authorization.message && (
          <div className="str-agents__tool-approval-card__message">
            {authorization.message}
          </div>
        )}
      </div>
      {outcome && (
        <div
          className="str-agents__tool-authorization-card__outcome"
          role="status"
        >
          {outcome}
        </div>
      )}
      {open && (
        <div className="str-agents__tool-approval-card__actions">
          <button
            className="str-agents__button str-agents__button--primary"
            disabled={authorization.isSending || !authorization.url}
            onClick={onConnect}
            type="button"
          >
            {authorization.isSending
              ? t('toolCall.authorization.connecting.label', 'Connecting…')
              : (authorization.connectTitle ??
                t('toolCall.authorization.connect.label', 'Connect'))}
          </button>
          <button
            className="str-agents__button str-agents__button--secondary"
            disabled={authorization.isSending}
            onClick={onDecline}
            type="button"
          >
            {authorization.declineTitle ??
              t('toolCall.authorization.notNow.label', 'Not now')}
          </button>
          {authorization.isSending && (
            <span className="str-agents__spinner">
              <IconLoading />
            </span>
          )}
        </div>
      )}
      {authorization.failed && (
        <div className="str-agents__tool-approval-card__failure" role="alert">
          {t(
            'toolCall.authorization.couldntOpen.error',
            "The sign-in couldn't be opened. Try again.",
          )}
        </div>
      )}
    </div>
  );
};
