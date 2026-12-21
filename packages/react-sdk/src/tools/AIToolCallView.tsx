import type { AIToolCall } from '@stream-io/stream-agents/chat';
import {
  formatCallDuration,
  isToolCallFinished,
  isToolCallWaiting,
  toolCallDetail,
  useToolCallElapsed,
} from '@stream-io/stream-agents/react';

import {
  IconAIHandRaised,
  IconAIKey,
  IconCheckmark,
  IconExclamationCircleFill,
  IconLoading,
  IconMinusCircle,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

// A status this package doesn't know reads as still running.
const StatusIcon = ({ call }: { call: AIToolCall }) => {
  switch (call.status) {
    case 'awaiting_approval':
      return <IconAIHandRaised />;
    case 'awaiting_authorization':
      return <IconAIKey />;
    case 'completed':
      return <IconCheckmark />;
    case 'failed':
      return <IconExclamationCircleFill />;
    case 'cancelled':
      return <IconMinusCircle />;
    default:
      return <IconLoading />;
  }
};

export type AIToolCallViewProps = {
  readonly part: AIToolCall;
  readonly className?: string | undefined;
};

/**
 * One tool call: what it does, how it is going, and how long it ran, ticking while it runs and
 * fixed once it is done. A failed one says it didn't complete, with what went wrong behind
 * "Details".
 */
export const AIToolCallView = ({ className, part }: AIToolCallViewProps) => {
  const { t, language } = useAgentTranslation();
  const finished = isToolCallFinished(part);
  const waiting = isToolCallWaiting(part);
  const running = !finished && !waiting;
  const elapsedMs = useToolCallElapsed(part);
  // A failure says so plainly, with what went wrong behind a disclosure for whoever wants it.
  // A call the person declined says so, as `toolCallDetail` has it, whatever its status.
  const failure =
    part.status === 'failed' && part.approval?.decision !== 'declined'
      ? part.detail
      : undefined;
  const detail = failure
    ? t('toolCall.status.failed.label', "Didn't complete")
    : toolCallDetail(part, t);
  return (
    <div
      className={cx(
        'str-agents__tool-call',
        `str-agents__tool-call--${running ? 'running' : part.status}`,
        className,
      )}
      data-status={part.status}
    >
      <span
        className={cx(
          'str-agents__tool-call__icon',
          waiting && 'str-agents__shimmer',
          running && 'str-agents__tool-call__icon--spinning',
        )}
      >
        <StatusIcon call={part} />
      </span>
      <span className="str-agents__tool-call__text">
        <span className="str-agents__tool-call__title">{part.title}</span>
        {detail && (
          <span className="str-agents__tool-call__detail">{detail}</span>
        )}
        {failure && (
          <details className="str-agents__tool-call__failure">
            <summary>{t('toolCall.failureDetails.label', 'Details')}</summary>
            <span className="str-agents__tool-call__failure-text">
              {failure}
            </span>
          </details>
        )}
      </span>
      {elapsedMs !== undefined && (
        <span className="str-agents__tool-call__duration">
          {formatCallDuration(elapsedMs / 1000, language)}
        </span>
      )}
    </div>
  );
};
