import { useCopiedFlag } from '@stream-io/stream-agents/react';

import {
  IconAIShare,
  IconAIThumbsDown,
  IconAIThumbsDownFill,
  IconAIThumbsUp,
  IconAIThumbsUpFill,
  IconCheckmark,
  IconCopy,
  IconRefresh,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import type { ReplyActionsParams } from '../session/AgentSessionComponentFactory.js';
import { useAgentTranslation } from '../i18n/index.js';
import { AIBranchSwitcher } from './AIBranchSwitcher.js';

const copyText = async (text: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  // No clipboard API outside a secure context: copy a selection instead.
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
};

export type AIReplyActionsViewProps = ReplyActionsParams & {
  readonly className?: string | undefined;
};

/**
 * The actions under a finished reply: the switcher between its versions, copy and share (the
 * system's share sheet where the browser has one, else a copy) when it has text, and, as
 * `actions` offers them, regenerate and a thumbs up or down. Nothing with nothing to offer.
 * `AgentSessionView` shows none by default: pass it as the `ReplyActions` slot.
 */
export const AIReplyActionsView = ({
  actions,
  className,
  text,
}: AIReplyActionsViewProps) => {
  const { t } = useAgentTranslation();
  const { isCopied, markCopied } = useCopiedFlag(text);

  const copy = () => {
    copyText(text).then(markCopied, () => undefined);
  };
  const share = () => {
    if (typeof navigator.share !== 'function') {
      copy();
      return;
    }
    navigator.share({ text }).catch((error: unknown) => {
      // Closing the share sheet is not a failure.
      if (!(error instanceof Error && error.name === 'AbortError')) {
        copy();
      }
    });
  };
  const rating = actions?.rating;
  const onRate = actions?.onRate;
  const copyLabel = isCopied
    ? t('common.copied.label', 'Copied')
    : t('common.copy.label', 'Copy');
  // A reply that answers only in UI or attachments has no text to copy or share.
  const hasText = text.trim() !== '';
  if (
    !hasText &&
    !actions?.onRegenerate &&
    !onRate &&
    !(actions?.branch && actions.branch.count > 1)
  ) {
    return null;
  }
  return (
    <div
      aria-label={t('message.actions.accessibilityLabel', 'Reply actions')}
      className={cx('str-agents__reply-actions', className)}
      role="toolbar"
    >
      {actions?.branch && <AIBranchSwitcher {...actions.branch} />}
      {hasText && (
        <>
          <button
            aria-label={copyLabel}
            className="str-agents__reply-actions__button"
            onClick={copy}
            title={copyLabel}
            type="button"
          >
            {isCopied ? <IconCheckmark /> : <IconCopy />}
          </button>
          <button
            aria-label={t('common.share.label', 'Share')}
            className="str-agents__reply-actions__button"
            onClick={share}
            title={t('common.share.label', 'Share')}
            type="button"
          >
            <IconAIShare />
          </button>
        </>
      )}
      {actions?.onRegenerate && (
        <button
          aria-label={t('message.actions.regenerate.label', 'Regenerate')}
          className="str-agents__reply-actions__button"
          onClick={actions.onRegenerate}
          title={t('message.actions.regenerate.label', 'Regenerate')}
          type="button"
        >
          <IconRefresh />
        </button>
      )}
      {onRate && (
        <>
          <button
            aria-label={t(
              'message.actions.ratePositive.label',
              'Good response',
            )}
            aria-pressed={rating === 'positive'}
            className="str-agents__reply-actions__button"
            onClick={() => onRate(rating === 'positive' ? null : 'positive')}
            title={t('message.actions.ratePositive.label', 'Good response')}
            type="button"
          >
            {rating === 'positive' ? (
              <IconAIThumbsUpFill />
            ) : (
              <IconAIThumbsUp />
            )}
          </button>
          <button
            aria-label={t('message.actions.rateNegative.label', 'Bad response')}
            aria-pressed={rating === 'negative'}
            className="str-agents__reply-actions__button"
            onClick={() => onRate(rating === 'negative' ? null : 'negative')}
            title={t('message.actions.rateNegative.label', 'Bad response')}
            type="button"
          >
            {rating === 'negative' ? (
              <IconAIThumbsDownFill />
            ) : (
              <IconAIThumbsDown />
            )}
          </button>
        </>
      )}
    </div>
  );
};
