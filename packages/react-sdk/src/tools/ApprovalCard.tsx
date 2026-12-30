import {
  approvalLines,
  isLongToolArguments,
  toolArgumentsText,
} from '@stream-io/stream-agents/react';

import { IconHandRaisedFill, IconLoading } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import type { ToolApprovalCardProps } from './ToolApprovalCard.js';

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
 * A tool's question and its answers. In the chat, Allow comes first; over a call, a hand stands by
 * the question and the answers are at the end, the refusal first.
 */
export const ApprovalCard = ({
  approval,
  className,
  layout,
  onDecide,
}: ToolApprovalCardProps & { readonly layout: 'chat' | 'call' }) => {
  const { t } = useAgentTranslation();
  const args = toolArgumentsText(approval.arguments);
  const isCall = layout === 'call';
  const allow = (
    <button
      className="str-agents__button str-agents__button--primary"
      disabled={approval.isSending}
      key="allow"
      onClick={() => onDecide(true)}
      type="button"
    >
      {approval.allowTitle ?? t('toolCall.approval.allow.label', 'Allow')}
    </button>
  );
  const decline = (
    <button
      className="str-agents__button str-agents__button--secondary"
      disabled={approval.isSending}
      key="decline"
      onClick={() => onDecide(false)}
      type="button"
    >
      {approval.declineTitle ??
        t('toolCall.approval.dontAllow.label', "Don't Allow")}
    </button>
  );
  const spinner = approval.isSending && (
    <span className="str-agents__spinner" key="spinner">
      <IconLoading />
    </span>
  );
  return (
    <div
      aria-busy={approval.isSending}
      className={cx(
        'str-agents__tool-approval-card',
        isCall && 'str-agents__tool-approval-card--call',
        className,
      )}
      role="group"
    >
      <div className="str-agents__tool-approval-card__question">
        {isCall && <IconHandRaisedFill />}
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
      </div>
      {args !== undefined && <ToolArguments text={args} />}
      <div className="str-agents__tool-approval-card__actions">
        {isCall ? [spinner, decline, allow] : [allow, decline, spinner]}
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
