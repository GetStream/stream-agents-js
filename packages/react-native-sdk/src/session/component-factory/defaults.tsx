import { useMemo } from 'react';

import { MessageComposer } from '../../composer/MessageComposer';
import { SuggestionCardContent } from '../../composer/suggestions/SuggestionCardContent';
import { SuggestionCardDeck } from '../../composer/suggestions/SuggestionCardDeck';
import { AIMessageAttachmentView } from '../../message/AIMessageAttachmentView';
import { MessageMediaView } from '../../message/MessageMediaView';
import { UnsupportedPartView } from '../../message/AIMessagePartView';
import { AssistantMessageItem } from '../../message/AssistantMessageItem';
import { UserMessageItem } from '../../message/UserMessageItem';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView';
import { ToolAuthorizationCard } from '../../tools/ToolAuthorizationCard';
import { MessageList } from '../message-list/MessageList';
import { OlderMessagesLoadingView } from '../message-list/OlderMessagesLoadingView';
import { ScrollToLatestButton } from '../message-list/ScrollToLatestButton';
import {
  ConnectionFailedBanner,
  DefaultSessionConnectingState,
  DefaultSessionEmptyState,
  DefaultSessionFooter,
  OfflineBanner,
  SessionErrorState,
} from '../SessionStates';
import { VoiceCallStatusView } from '../VoiceCallStatusView';
import { Nothing, PlainEntry, useComponentOverrides } from './context';
import type { AgentSessionComponentFactory } from './types';

/** The views `AgentSessionView` and `MessageList` show unless told otherwise. */
export const DefaultAgentSessionComponentFactory: AgentSessionComponentFactory =
  Object.freeze({
    TopBar: Nothing,
    EmptyView: DefaultSessionEmptyState,
    ConnectingView: DefaultSessionConnectingState,
    ConnectionFailedView: SessionErrorState,
    ConnectionFailedBanner,
    OfflineBanner,
    Footer: DefaultSessionFooter,
    SuggestionsView: SuggestionCardDeck,
    SuggestionContent: SuggestionCardContent,
    MessageList,
    OlderMessagesLoadingView,
    ScrollToLatestButton,
    ThinkingView: AIThinkingView,
    MessageEntry: PlainEntry,
    MessageComposer,
    UserMessage: UserMessageItem,
    AssistantMessage: AssistantMessageItem,
    Attachment: AIMessageAttachmentView,
    MessageMedia: MessageMediaView,
    ReplyActions: Nothing,
    ToolAuthorization: ToolAuthorizationCard,
    OtherPart: UnsupportedPartView,
    VoiceCallStatus: VoiceCallStatusView,
  });

/** The views of the nearest `AgentSessionView` or `MessageList`, else the defaults. */
export const useComponentFactory = (): AgentSessionComponentFactory => {
  const overrides = useComponentOverrides();
  return useMemo(
    () => ({ ...DefaultAgentSessionComponentFactory, ...overrides }),
    [overrides],
  );
};
