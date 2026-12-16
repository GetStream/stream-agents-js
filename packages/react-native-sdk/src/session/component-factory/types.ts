import type {
  AIReplyActions,
  AssistantMessageParams,
  AttachmentParams,
  BranchSwitch,
  OtherPartParams,
  ReplyActionsParams,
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

// What the slots render, from the views' shared core, for the views here that read them.
export type {
  AIReplyActions,
  AssistantMessageParams,
  AttachmentParams,
  BranchSwitch,
  OtherPartParams,
  ReplyActionsParams,
  ToolAuthorizationParams,
  UserMessageParams,
};

/**
 * What the `TopBar` slot renders: whether the conversation has messages, and whether the starters
 * show as a list, with the way to close it, which the design puts in the bar's leading button.
 */
export type TopBarProps = {
  readonly hasMessages: boolean;
  readonly suggestionsOpen: boolean;
  readonly closeSuggestions: () => void;
};

/** What the `ConnectionFailedView` slot renders: why the session could not be opened. */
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
  readonly MessageComposer: ComponentType<MessageComposerProps>;
  readonly UserMessage: ComponentType<UserMessageParams>;
  readonly AssistantMessage: ComponentType<AssistantMessageParams>;
  readonly Attachment: ComponentType<AttachmentParams>;
  readonly ReplyActions: ComponentType<ReplyActionsParams>;
  readonly ToolAuthorization: ComponentType<ToolAuthorizationParams>;
  readonly OtherPart: ComponentType<OtherPartParams>;
};
