import type { AIToolApproval } from '@stream-io/stream-agents/chat';
import {
  approvalLines,
  isLongToolArguments,
  toolArgumentsText,
} from '@stream-io/stream-agents/react';

import { IconLoading } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type ToolApprovalCardProps = {
  readonly approval: AIToolApproval;
  /** Called with the person's answer. */
  readonly onDecide: (allowed: boolean) => void;
  readonly className?: string | undefined;
};

/**
 * What a call will send, as JSON: in full when short, else folded under "What it sends", which the
 * person opens to read it.
 */
const ToolArguments = ({ text }: { readonly text: string }) => {
  const { t } = useAgentTranslation();
  const code = <pre className="str-agents__tool-arguments__code">{text}</pre>;
  return isLongToolArguments(text) ? (
    <details className="str-agents__tool-arguments">
      <summary className="str-agents__tool-arguments__label">
        {t('toolCall.approval.whatItSends.label', 'What it sends')}
      </summary>
      {code}
    </details>
  ) : (
    <div
      aria-label={t('toolCall.approval.whatItSends.label', 'What it sends')}
      className="str-agents__tool-arguments"
      role="group"
    >
      {code}
    </div>
  );
};

/**
 * Asks the person a tool call's question, such as "Share your location?", with the agent's reason,
 * what allowing it shares and what the call will send (`arguments`), and an Allow and a Don't Allow
 * button. The buttons wait while the
 * answer is on its way (`isSending`), and one that could not be sent (`failed`) can be given again.
 */
export const ToolApprovalCard = ({
  approval,
  className,
  onDecide,
}: ToolApprovalCardProps) => {
  const { t } = useAgentTranslation();
  const args = toolArgumentsText(approval.arguments);
  return (
    <div
      aria-busy={approval.isSending}
      className={cx('str-agents__tool-approval-card', className)}
      role="group"
    >
      <div className="str-agents__tool-approval-card__text">
        <div className="str-agents__tool-approval-card__title">
          {approval.title}
        </div>
        {approvalLines(approval).map((line) => (
          <div className="str-agents__tool-approval-card__message" key={line}>
            {line}
          </div>
        ))}
      </div>
      {args !== undefined && <ToolArguments text={args} />}
      <div className="str-agents__tool-approval-card__actions">
        <button
          className="str-agents__button str-agents__button--primary"
          disabled={approval.isSending}
          onClick={() => onDecide(true)}
          type="button"
        >
          {approval.allowTitle ?? t('toolCall.approval.allow.label', 'Allow')}
        </button>
        <button
          className="str-agents__button str-agents__button--secondary"
          disabled={approval.isSending}
          onClick={() => onDecide(false)}
          type="button"
        >
          {approval.declineTitle ??
            t('toolCall.approval.dontAllow.label', "Don't Allow")}
        </button>
        {approval.isSending && (
          <span className="str-agents__spinner">
            <IconLoading />
          </span>
        )}
      </div>
      {approval.failed && (
        <div className="str-agents__tool-approval-card__failure" role="alert">
          {t(
            'toolCall.approval.answerNotSent.error',
            "Your answer couldn't be sent. Try again.",
          )}
        </div>
      )}
    </div>
  );
};
