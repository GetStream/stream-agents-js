import { useMemo } from 'react';

import { MessageComposer } from '../../composer/MessageComposer.js';
import { SuggestionCardContent } from '../../composer/suggestions/SuggestionCardContent.js';
import { SuggestionCardDeck } from '../../composer/suggestions/SuggestionCardDeck.js';
import { AIMessageAttachmentView } from '../../message/AIMessageAttachmentView.js';
import { AssistantMessageItem } from '../../message/AssistantMessageItem.js';
import { MessageMediaView } from '../../message/MessageMediaView.js';
import { UserMessageItem } from '../../message/UserMessageItem.js';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView.js';
import { ToolAuthorizationCard } from '../../tools/ToolAuthorizationCard.js';
import { MessageList } from '../message-list/MessageList.js';
import { OlderMessagesLoadingView } from '../message-list/OlderMessagesLoadingView.js';
import { ScrollToLatestButton } from '../message-list/ScrollToLatestButton.js';
import {
  ConnectionFailedBanner,
  DefaultSessionConnectingState,
  DefaultSessionEmptyState,
  DefaultSessionFooter,
  OfflineBanner,
  SessionErrorState,
} from '../SessionStates.js';
import { VoiceCallStatusView } from '../VoiceCallStatusView.js';
import {
  NO_TOOL_VIEWS,
  Nothing,
  PlainEntry,
  useComponentOverrides,
} from './context.js';
import type { AgentSessionComponentFactory } from './types.js';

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
    OtherPart: Nothing,
    VoiceCallStatus: VoiceCallStatusView,
    ToolViews: NO_TOOL_VIEWS,
  });

/** The views of the nearest `AgentSessionView` or `MessageList`, else the defaults. */
export const useComponentFactory = (): AgentSessionComponentFactory => {
  const overrides = useComponentOverrides();
  return useMemo(
    () => ({ ...DefaultAgentSessionComponentFactory, ...overrides }),
    [overrides],
  );
};
