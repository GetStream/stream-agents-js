import type {
  AIReplyActions,
  AssistantMessageParams,
  AttachmentParams,
  BranchSwitch,
  MessageEntryParams,
  MessageMediaParams,
  OtherPartParams,
  ReplyActionsParams,
  ScrollToLatestButtonParams,
  ThinkingViewParams,
  ToolAuthorizationParams,
  UserMessageParams,
} from '@stream-io/stream-agents/react';
import type { ComponentType } from 'react';

import type { MessageComposerProps } from '../../composer/MessageComposer';
import type { SuggestionContentProps } from '../../composer/suggestions/SuggestionCardContent';
import type { SuggestionCardDeckProps } from '../../composer/suggestions/SuggestionCardDeck';
import type { MessageListProps } from '../message-list/MessageList';
import type {
  DefaultSessionFooterProps,
  OfflineBannerProps,
  SessionErrorStateProps,
} from '../SessionStates';
import type { VoiceCallStatusViewProps } from '../VoiceCallStatusView';

// What the slots render, from the views' shared core, for the views here that read them.
export type {
  AIReplyActions,
  AssistantMessageParams,
  AttachmentParams,
  BranchSwitch,
  MessageEntryParams,
  MessageMediaParams,
  OtherPartParams,
  ReplyActionsParams,
  ScrollToLatestButtonParams,
  ThinkingViewParams,
  ToolAuthorizationParams,
  UserMessageParams,
};

/** What the `TopBar` slot renders: whether the conversation has messages. */
export type TopBarProps = {
  readonly hasMessages: boolean;
};

/** What the `ConnectionFailedView` and `ConnectionFailedBanner` slots render: why the session could not be opened. */
export type ConnectionFailedParams = SessionErrorStateProps;

/**
 * The views of `AgentSessionView` and `MessageList`, one per slot: the counterpart of iOS's
 * `AgentSessionComponentFactory`. Pass the slots to change as `componentFactory`; the rest are
 * `DefaultAgentSessionComponentFactory`'s. `ReplyActions` renders nothing by default: pass
 * `AIReplyActionsView`, or your own, to show actions under replies.
 *
 * ```tsx
 * <AgentSessionView state={state} componentFactory={{ ReplyActions: AIReplyActionsView }} />
 * ```
 */
export type AgentSessionComponentFactory = {
  readonly TopBar: ComponentType<TopBarProps>;
  readonly EmptyView: ComponentType;
  readonly ConnectingView: ComponentType;
  readonly ConnectionFailedView: ComponentType<ConnectionFailedParams>;
  /** Why the session could not open, in a line over a conversation that shows. */
  readonly ConnectionFailedBanner: ComponentType<ConnectionFailedParams>;
  readonly OfflineBanner: ComponentType<OfflineBannerProps>;
  readonly Footer: ComponentType<DefaultSessionFooterProps>;
  readonly SuggestionsView: ComponentType<SuggestionCardDeckProps>;
  /**
   * The inside of each starter card in `SuggestionsView`, which moves it between the stack and the
   * list. It is mounted once per card and kept as the card moves: follow the card with
   * `useSuggestionCard`.
   */
  readonly SuggestionContent: ComponentType<SuggestionContentProps>;
  readonly MessageList: ComponentType<MessageListProps>;
  /** Shows above the messages while there are older ones to load, which the list does by itself. */
  readonly OlderMessagesLoadingView: ComponentType;
  /** The button back to the latest message. The list places it, and shows it when it is of use. */
  readonly ScrollToLatestButton: ComponentType<ScrollToLatestButtonParams>;
  /** The agent thinking before its reply shows, or between its steps: `AIThinkingView` by default. */
  readonly ThinkingView: ComponentType<ThinkingViewParams>;
  /**
   * Goes around each message of the list, the person's and the agent's, such as to add an avatar or
   * a time: render `children` for the message itself. Only the message by default. The
   * list reuses its rows, so state it keeps has to start afresh for a new `message.id`.
   */
  readonly MessageEntry: ComponentType<MessageEntryParams>;
  readonly MessageComposer: ComponentType<MessageComposerProps>;
  readonly UserMessage: ComponentType<UserMessageParams>;
  readonly AssistantMessage: ComponentType<AssistantMessageParams>;
  readonly Attachment: ComponentType<AttachmentParams>;
  /** The photos the person sent with a message, above its text: `MessageMediaView` by default. */
  readonly MessageMedia: ComponentType<MessageMediaParams>;
  readonly ReplyActions: ComponentType<ReplyActionsParams>;
  readonly ToolAuthorization: ComponentType<ToolAuthorizationParams>;
  readonly OtherPart: ComponentType<OtherPartParams>;
  /** The line a voice call leaves in the conversation once it is over. */
  readonly VoiceCallStatus: ComponentType<VoiceCallStatusViewProps>;
};
