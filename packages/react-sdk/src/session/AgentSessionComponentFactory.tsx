import type { AIToolCall } from '@stream-io/stream-agents/chat';
import type {
  AIReplyActions,
  AssistantMessageParams,
  AttachmentParams,
  BranchSwitch,
  OtherPartParams,
  ReplyActionsParams,
  ToolAuthorizationParams,
  ToolCallActions,
  UserMessageParams,
} from '@stream-io/stream-agents/react';
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
} from 'react';

import {
  MessageComposer,
  type MessageComposerProps,
} from '../composer/MessageComposer.js';
import {
  SuggestionCardContent,
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
  type SuggestionContentProps,
} from '../composer/SuggestionCardDeck.js';
import { AIMessageAttachmentView } from '../message/AIMessageAttachmentView.js';
import { AssistantMessageItem } from '../message/AssistantMessageItem.js';
import { UserMessageItem } from '../message/UserMessageItem.js';
import { ToolAuthorizationCard } from '../tools/ToolAuthorizationCard.js';
import { MessageList, type MessageListProps } from './MessageList.js';
import {
  DefaultSessionConnectingState,
  DefaultSessionEmptyState,
  DefaultSessionFooter,
  type DefaultSessionFooterProps,
  OfflineBanner,
  type OfflineBannerProps,
  SessionErrorState,
  type SessionErrorStateProps,
} from './SessionStates.js';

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

/** What a view of the `ToolViews` slot renders: one call to its tool, in place of the call's row. */
export type ToolViewParams = {
  readonly call: AIToolCall;
  readonly actions: ToolCallActions;
};

/** What the `ConnectionFailedView` slot renders: why the session could not be opened. */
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
  readonly OfflineBanner: ComponentType<OfflineBannerProps>;
  readonly Footer: ComponentType<DefaultSessionFooterProps>;
  readonly SuggestionsView: ComponentType<SuggestionCardDeckProps>;
  /** The inside of each starter card in `SuggestionsView`: `SuggestionCardContent` by default. */
  readonly SuggestionContent: ComponentType<SuggestionContentProps>;
  readonly MessageList: ComponentType<MessageListProps>;
  readonly MessageComposer: ComponentType<MessageComposerProps>;
  readonly UserMessage: ComponentType<UserMessageParams>;
  readonly AssistantMessage: ComponentType<AssistantMessageParams>;
  readonly Attachment: ComponentType<AttachmentParams>;
  readonly ReplyActions: ComponentType<ReplyActionsParams>;
  readonly ToolAuthorization: ComponentType<ToolAuthorizationParams>;
  readonly OtherPart: ComponentType<OtherPartParams>;
  /**
   * Views of their own for some tools' calls, by the tool's name, shown in place of the call's
   * row: such as `userQuestionViews(questions)` for the agent's questions and
   * `taskPlanViews(plans)` for its plan. None by default.
   */
  readonly ToolViews: Readonly<Record<string, ComponentType<ToolViewParams>>>;
};

const Nothing = () => null;

// Each default is a function that names its view when it renders, not when this module loads:
// the views read the factory too, so they import this module, and it them.
/** The views `AgentSessionView` and `MessageList` show unless told otherwise. */
export const DefaultAgentSessionComponentFactory: AgentSessionComponentFactory =
  Object.freeze({
    TopBar: Nothing,
    EmptyView: () => <DefaultSessionEmptyState />,
    ConnectingView: () => <DefaultSessionConnectingState />,
    ConnectionFailedView: (props: ConnectionFailedParams) => (
      <SessionErrorState {...props} />
    ),
    OfflineBanner: (props: OfflineBannerProps) => <OfflineBanner {...props} />,
    Footer: (props: DefaultSessionFooterProps) => (
      <DefaultSessionFooter {...props} />
    ),
    SuggestionsView: (props: SuggestionCardDeckProps) => (
      <SuggestionCardDeck {...props} />
    ),
    SuggestionContent: (props: SuggestionContentProps) => (
      <SuggestionCardContent {...props} />
    ),
    MessageList: (props: MessageListProps) => <MessageList {...props} />,
    MessageComposer: (props: MessageComposerProps) => (
      <MessageComposer {...props} />
    ),
    UserMessage: (props: UserMessageParams) => <UserMessageItem {...props} />,
    AssistantMessage: (props: AssistantMessageParams) => (
      <AssistantMessageItem {...props} />
    ),
    Attachment: (props: AttachmentParams) => (
      <AIMessageAttachmentView {...props} />
    ),
    ReplyActions: Nothing,
    ToolAuthorization: ({
      authorization,
      onConnect,
      onDecline,
    }: ToolAuthorizationParams) => (
      <ToolAuthorizationCard
        authorization={authorization}
        onConnect={onConnect}
        onDecline={onDecline}
      />
    ),
    OtherPart: Nothing,
    ToolViews: Object.freeze({}),
  });

const ComponentFactoryContext = createContext<
  AgentSessionComponentFactory | undefined
>(undefined);

/** The views of the nearest `AgentSessionView` or `MessageList`, else the defaults. */
export const useComponentFactory = (): AgentSessionComponentFactory =>
  useContext(ComponentFactoryContext) ?? DefaultAgentSessionComponentFactory;

/** Hands the views inside it `componentFactory`'s slots, over those of the factory above. */
export const ComponentFactoryProvider = ({
  children,
  componentFactory,
}: {
  children?: ReactNode;
  componentFactory: Partial<AgentSessionComponentFactory> | undefined;
}) => {
  const outer = useComponentFactory();
  const merged = useMemo(
    () => (componentFactory ? { ...outer, ...componentFactory } : outer),
    [outer, componentFactory],
  );
  return (
    <ComponentFactoryContext.Provider value={merged}>
      {children}
    </ComponentFactoryContext.Provider>
  );
};
