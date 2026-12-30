import {
  aiUIDocumentOf,
  branchSwitchOf,
  hasOtherReplyVersions,
  type MessageListEntry,
  type MessageListOffers,
  replyActionsOf,
  uiPartOf,
  useReplyWriting,
} from '@stream-io/stream-agents/react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import type { AIUIHost } from '../../generative-ui/AIUIHost';
import { AIUIGenerated } from '../../generative-ui/AIUIView';
import { primitives } from '../../internal/tokens';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView';
import { AssistantMessageItem } from '../../message/AssistantMessageItem';
import { UserMessageItem } from '../../message/UserMessageItem';
import {
  Nothing,
  PlainEntry,
  useComponentOverrides,
} from '../component-factory/context';
import { REPLY_ACTIONS_IN, THINKING_IN } from './rows';

type EntryViewProps = {
  readonly entry: MessageListEntry;
  readonly offers: MessageListOffers;
  readonly showToolCalls: boolean;
  readonly thinkingSince: number | undefined;
  readonly ui: AIUIHost | undefined;
};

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
  const { isWriting, onWritingChange, wasWatched } = useReplyWriting(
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
  const { answering, state } = offers;
  if (message.role === 'user') {
    const canEdit =
      offers.actions.includes('edit') && !answering && state.canEdit(message);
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
      isStreaming={document.isStreaming || wasWatched}
      messageId={message.id}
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
  const showsActions =
    ReplyActions !== Nothing &&
    !message.isGenerating &&
    !isWriting &&
    hasAnswer &&
    !isWritingUI;
  return (
    <View style={styles.reply}>
      <AssistantMessage
        attachments={message.attachments}
        generatedUI={generatedUI}
        isGenerating={message.isGenerating}
        message={message}
        onWritingChange={onWritingChange}
        parts={message.parts}
        showToolCalls={showToolCalls}
        state={state}
        text={showsUI ? '' : message.text}
      />
      {thinkingSince !== undefined ? (
        <Animated.View entering={THINKING_IN} style={styles.thinking}>
          <ThinkingView since={thinkingSince} state={state} />
        </Animated.View>
      ) : null}
      {showsActions ? (
        <Animated.View {...(wasWatched ? { entering: REPLY_ACTIONS_IN } : {})}>
          <ReplyActions
            actions={replyActionsOf(offers, message)}
            isLatestReply={entry.isLatestReply}
            message={message}
            text={message.text}
          />
        </Animated.View>
      ) : null}
    </View>
  );
};

export const EntryView = (props: EntryViewProps) => {
  const { MessageEntry = PlainEntry } = useComponentOverrides();
  const { entry, offers } = props;
  const message = entry.message ?? entry.pending?.message;
  if (!message) return null;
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
};

const styles = StyleSheet.create({
  reply: { gap: primitives.spacingXs },
  thinking: { marginTop: primitives.spacingXs },
});
