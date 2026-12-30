import {
  aiUIDocumentOf,
  branchSwitchOf,
  hasOtherReplyVersions,
  type MessageListEntry,
  type MessageListOffers,
  replyActionsOf,
  sameMessageAttachments,
  uiPartOf,
  useReplyWriting,
} from '@stream-io/stream-agents/react';
import { type ComponentType, memo } from 'react';

import type { AIUIHost } from '../../generative-ui/AIUIHost.js';
import { AIUIGenerated } from '../../generative-ui/AIUIView.js';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView.js';
import type { AssistantMessageParams } from '../component-factory/types.js';
import { AssistantMessageItem } from '../../message/AssistantMessageItem.js';
import { UserMessageItem } from '../../message/UserMessageItem.js';
import {
  Nothing,
  PlainEntry,
  useComponentOverrides,
} from '../component-factory/context.js';

type EntryViewProps = {
  readonly entry: MessageListEntry;
  /** When the agent started thinking again between the steps of this reply, if it is. */
  readonly thinkingSince: number | undefined;
  readonly offers: MessageListOffers;
  readonly ui: AIUIHost | undefined;
  /** The host's version: what its renderers show changed when it does. */
  readonly uiVersion: unknown;
  readonly showToolCalls: boolean;
};

// A row draws the same while its message does: the state keeps a message that didn't change the
// same object, so a reply streaming in at the end leaves the rows above it alone.
const sameEntry = (
  { entry: a, ...was }: EntryViewProps,
  { entry: b, ...is }: EntryViewProps,
) =>
  a.id === b.id &&
  a.message === b.message &&
  a.pending?.message === b.pending?.message &&
  a.isLatestReply === b.isLatestReply &&
  sameMessageAttachments(a.sentAttachments, b.sentAttachments) &&
  was.thinkingSince === is.thinkingSince &&
  was.offers === is.offers &&
  was.ui === is.ui &&
  was.uiVersion === is.uiVersion &&
  was.showToolCalls === is.showToolCalls;

// A reply's view draws again when its message does, not when its actions come and go as its text is
// typed out.
const AssistantMessageView = memo(
  ({
    slot: Slot,
    ...params
  }: AssistantMessageParams & {
    readonly slot: ComponentType<AssistantMessageParams>;
  }) => <Slot {...params} />,
);
AssistantMessageView.displayName = 'AssistantMessageView';

const EntryContent = ({
  entry,
  offers,
  showToolCalls,
  thinkingSince,
  ui,
}: EntryViewProps) => {
  const {
    AssistantMessage = AssistantMessageItem,
    ReplyActions = Nothing,
    ThinkingView = AIThinkingView,
    UserMessage = UserMessageItem,
  } = useComponentOverrides();
  const { message, pending } = entry;
  const isReply = !!message && message.role !== 'user';
  const { isWriting, onWritingChange } = useReplyWriting(
    isReply ? message.id : undefined,
    !!message?.isGenerating,
  );
  if (!message) {
    return pending ? (
      <UserMessage
        attachments={pending.attachments}
        message={pending.message}
        text={pending.text}
      />
    ) : null;
  }
  const { busy, state } = offers;
  if (message.role === 'user') {
    const canEdit =
      offers.actions.includes('edit') && !busy && state.canEdit(message);
    return (
      <UserMessage
        attachments={
          entry.sentAttachments.length
            ? entry.sentAttachments
            : message.attachments
        }
        branch={branchSwitchOf(offers, message, 'question')}
        message={message}
        onEdit={canEdit ? (text) => state.edit(message, text) : undefined}
        text={message.text}
      />
    );
  }
  // The UI the agent wrote for the reply, when one of the host's renderers shows it: in place of
  // the reply's text, where its parts have it.
  const part = uiPartOf(message);
  const document = part && aiUIDocumentOf(part);
  const content = ui && document ? ui.content(document, message.id) : null;
  const showsUI = !!document && content !== null && content !== undefined;
  const generatedUI = showsUI ? (
    <AIUIGenerated
      isStreaming={document.isStreaming}
      onError={(error) => ui?.fail(message.id, error)}
    >
      {content}
    </AIUIGenerated>
  ) : undefined;
  // A finished reply has its actions under it whether it answers in text or in UI, once written,
  // and a version with neither for its switcher.
  const hasAnswer =
    message.text !== '' ||
    message.attachments.length > 0 ||
    showsUI ||
    hasOtherReplyVersions(message);
  const isWritingUI = showsUI && document.isStreaming;
  return (
    <div
      className="str-agents__message-list__reply"
      data-message-id={message.id}
    >
      <AssistantMessageView
        attachments={message.attachments}
        generatedUI={generatedUI}
        isGenerating={message.isGenerating}
        message={message}
        onWritingChange={onWritingChange}
        parts={message.parts}
        showToolCalls={showToolCalls}
        slot={AssistantMessage}
        state={state}
        text={showsUI ? '' : message.text}
      />
      {thinkingSince !== undefined && (
        <ThinkingView since={thinkingSince} state={state} />
      )}
      {!message.isGenerating && !isWriting && hasAnswer && !isWritingUI && (
        <ReplyActions
          actions={replyActionsOf(offers, message)}
          isLatestReply={entry.isLatestReply}
          message={message}
          text={message.text}
        />
      )}
    </div>
  );
};

export const EntryView = memo((props: EntryViewProps) => {
  const { MessageEntry = PlainEntry } = useComponentOverrides();
  const { entry, offers } = props;
  const message = entry.message ?? entry.pending?.message;
  if (!message) {
    return null;
  }
  return (
    <MessageEntry
      isFromUser={entry.isFromUser}
      isLatestReply={entry.isLatestReply}
      message={message}
      state={offers.state}
    >
      <EntryContent {...props} />
    </MessageEntry>
  );
}, sameEntry);
EntryView.displayName = 'EntryView';
