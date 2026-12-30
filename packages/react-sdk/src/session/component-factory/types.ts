import type { AIToolCall } from '@stream-io/stream-agents/chat';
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
  ToolCallActions,
  UserMessageParams,
} from '@stream-io/stream-agents/react';
import type { ComponentType } from 'react';

import type { MessageComposerProps } from '../../composer/MessageComposer.js';
import type { SuggestionCardDeckProps } from '../../composer/suggestions/SuggestionCardDeck.js';
import type { SuggestionContentProps } from '../../composer/suggestions/SuggestionCardContent.js';
import type { MessageListProps } from '../message-list/MessageList.js';
import type { VoiceCallStatusViewProps } from '../VoiceCallStatusView.js';
import type {
  DefaultSessionFooterProps,
  OfflineBannerProps,
  SessionErrorStateProps,
} from '../SessionStates.js';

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

/** What a view of the `ToolViews` slot renders: one call to its tool, in place of the call's row. */
export type ToolViewParams = {
  readonly call: AIToolCall;
  readonly actions: ToolCallActions;
};

/** What the `ConnectionFailedView` and `ConnectionFailedBanner` slots render: why the session could not be opened. */
export type ConnectionFailedParams = SessionErrorStateProps;

/** What the `TopBar` slot renders: the bar over the conversation. */
export type TopBarProps = {
  readonly hasMessages: boolean;
  /** Whether the starters are open as a list, when the bar's leading button can close them. */
  readonly suggestionsOpen: boolean;
  /** Puts the starters back on their stack, such as from a close button in place of the leading one. */
  readonly closeSuggestions: () => void;
};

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
  /** The inside of each starter card in `SuggestionsView`: `SuggestionCardContent` by default. */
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
   * a time: render `children` for the message itself. Only the message by default.
   */
  readonly MessageEntry: ComponentType<MessageEntryParams>;
  readonly MessageComposer: ComponentType<MessageComposerProps>;
  readonly UserMessage: ComponentType<UserMessageParams>;
  readonly AssistantMessage: ComponentType<AssistantMessageParams>;
  readonly Attachment: ComponentType<AttachmentParams>;
  /** A message's photos and videos, in their own row above its text: `MessageMediaView` by default. */
  readonly MessageMedia: ComponentType<MessageMediaParams>;
  readonly ReplyActions: ComponentType<ReplyActionsParams>;
  readonly ToolAuthorization: ComponentType<ToolAuthorizationParams>;
  readonly OtherPart: ComponentType<OtherPartParams>;
  /** The line a voice call leaves in the conversation: `VoiceCallStatusView` by default. */
  readonly VoiceCallStatus: ComponentType<VoiceCallStatusViewProps>;
  /**
   * Views of their own for some tools' calls, by the tool's name, shown in place of the call's
   * row: such as `userQuestionViews(questions)` for the agent's questions and
   * `taskPlanViews(plans)` for its plan. None by default.
   */
  readonly ToolViews: Readonly<Record<string, ComponentType<ToolViewParams>>>;
};
