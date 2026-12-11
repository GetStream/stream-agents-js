import type { AIToolApproval } from '@stream-io/stream-agents/chat';
import {
  approvalLines,
  isLongToolArguments,
  toolArgumentsText,
} from '@stream-io/stream-agents/react';

import { IconLoading } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';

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
  const strings = useAgentStrings();
  const code = <pre className="str-agents__tool-arguments__code">{text}</pre>;
  return isLongToolArguments(text) ? (
    <details className="str-agents__tool-arguments">
      <summary className="str-agents__tool-arguments__label">
        {strings.whatItSends}
      </summary>
      {code}
    </details>
  ) : (
    <div
      aria-label={strings.whatItSends}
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
  const strings = useAgentStrings();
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
          {approval.allowTitle ?? strings.allow}
        </button>
        <button
          className="str-agents__button str-agents__button--secondary"
          disabled={approval.isSending}
          onClick={() => onDecide(false)}
          type="button"
        >
          {approval.declineTitle ?? strings.dontAllow}
        </button>
        {approval.isSending && (
          <span className="str-agents__spinner">
            <IconLoading />
          </span>
        )}
      </div>
      {approval.failed && (
        <div className="str-agents__tool-approval-card__failure" role="alert">
          {strings.answerNotSent}
        </div>
      )}
    </div>
  );
};
