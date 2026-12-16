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
} from '../composer/MessageComposer';
import {
  SuggestionCardContent,
  type SuggestionContentProps,
} from '../composer/SuggestionCard';
import {
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
} from '../composer/SuggestionCardDeck';
import { AIMessageAttachmentView } from '../message/AIMessageAttachmentView';
import { UnsupportedPartView } from '../message/AIMessagePartView';
import { AssistantMessageItem } from '../message/AssistantMessageItem';
import { UserMessageItem } from '../message/UserMessageItem';
import { ToolAuthorizationCard } from '../tools/ToolAuthorizationCard';
import { MessageList, type MessageListProps } from './MessageList';
import {
  DefaultSessionConnectingState,
  DefaultSessionEmptyState,
  DefaultSessionFooter,
  type DefaultSessionFooterProps,
  OfflineBanner,
  type OfflineBannerProps,
  SessionErrorState,
  type SessionErrorStateProps,
} from './SessionStates';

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
    OtherPart: (props: OtherPartParams) => <UnsupportedPartView {...props} />,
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
