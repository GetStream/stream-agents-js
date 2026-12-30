// The views of a conversation with an agent, on `AgentSessionState` from
// `@stream-io/stream-agents/chat`: the counterpart of iOS's StreamAgentsUI.

export {
  AgentSessionView,
  type AgentSessionViewProps,
} from './session/AgentSessionView.js';
export {
  type AgentSessionComponentFactory,
  type ConnectionFailedParams,
  type ToolViewParams,
  type TopBarProps,
} from './session/component-factory/types.js';
export { ComponentFactoryProvider } from './session/component-factory/context.js';
export {
  DefaultAgentSessionComponentFactory,
  useComponentFactory,
} from './session/component-factory/defaults.js';
export {
  MessageList,
  type MessageListProps,
} from './session/message-list/MessageList.js';
export { OlderMessagesLoadingView } from './session/message-list/OlderMessagesLoadingView.js';
export { ScrollToLatestButton } from './session/message-list/ScrollToLatestButton.js';
export {
  ConnectionFailedBanner,
  DefaultSessionConnectingState,
  DefaultSessionEmptyState,
  DefaultSessionFooter,
  type DefaultSessionFooterProps,
  OfflineBanner,
  type OfflineBannerProps,
  SessionErrorState,
  type SessionErrorStateProps,
} from './session/SessionStates.js';
export {
  VoiceCallStatusView,
  type VoiceCallStatusViewProps,
} from './session/VoiceCallStatusView.js';

export {
  AgentHistoryLayout,
  type AgentHistoryLayoutProps,
  type AgentHistoryLayoutValue,
  AgentHistoryToggle,
  type AgentHistoryToggleProps,
  useAgentHistoryLayout,
} from './history/AgentHistoryLayout.js';
export {
  AgentHistoryView,
  type AgentHistoryViewProps,
} from './history/AgentHistoryView.js';

export {
  UserMessageItem,
  type UserMessageItemProps,
} from './message/UserMessageItem.js';
export {
  AssistantMessageItem,
  type AssistantMessageItemProps,
} from './message/AssistantMessageItem.js';
export {
  AIMessagePartView,
  type AIMessagePartViewProps,
} from './message/AIMessagePartView.js';
export {
  AIBranchSwitcher,
  type AIBranchSwitcherProps,
} from './message/AIBranchSwitcher.js';
export {
  AIMessageAttachmentView,
  type AIMessageAttachmentViewProps,
  safeAttachmentUrl,
} from './message/AIMessageAttachmentView.js';
export { MediaViewer, type MediaViewerProps } from './message/MediaViewer.js';
export {
  MessageMediaView,
  type MessageMediaViewProps,
} from './message/MessageMediaView.js';
export {
  AIReplyActionsView,
  type AIReplyActionsViewProps,
} from './message/AIReplyActionsView.js';
export {
  AITypingIndicatorView,
  type AITypingIndicatorViewProps,
} from './message/AITypingIndicatorView.js';
export { SourcesRow, type SourcesRowProps } from './message/SourcesRow.js';
export {
  StreamingMessageView,
  type StreamingMessageViewProps,
} from './message/StreamingMessageView.js';

export {
  AIToolCallView,
  type AIToolCallViewProps,
} from './tools/AIToolCallView.js';
export {
  NeedsInputCard,
  type NeedsInputCardProps,
  userQuestionViews,
} from './tools/NeedsInputCard.js';
export {
  AgentTaskList,
  type AgentTaskListProps,
  taskPlanViews,
} from './tools/AgentTaskList.js';
export {
  ToolApprovalCard,
  type ToolApprovalCardProps,
} from './tools/ToolApprovalCard.js';
export {
  ToolAuthorizationCard,
  type ToolAuthorizationCardProps,
} from './tools/ToolAuthorizationCard.js';
export {
  ToolCallsPanel,
  type ToolCallsPanelProps,
} from './tools/ToolCallsPanel.js';
export {
  completeConnectorSignIn,
  type CompleteConnectorSignInOptions,
  CONNECTOR_SIGN_IN_CHANNEL,
  popupSignIn,
  type PopupSignInOptions,
} from './tools/popupSignIn.js';

export {
  AIThinkingView,
  type AIThinkingViewProps,
  StreamingReasoningView,
  type StreamingReasoningViewProps,
} from './reasoning/StreamingReasoningView.js';

export { AIMarkdown, type AIMarkdownProps } from './markdown/AIMarkdown.js';
export {
  AIMarkdownImageUrlProvider,
  type AIMarkdownImageUrlProviderProps,
} from './markdown/elements.js';

export {
  type AICodeHighlighterProps,
  type AIMarkdownCodeBlockProps,
  type AIMarkdownCodeBlocks,
  AIMarkdownLazyView,
  type AIMarkdownLazyViewProps,
  type AIMarkdownPlugin,
  AIMarkdownPluginsProvider,
  type AIMarkdownPluginsProviderProps,
} from './markdown/plugins.js';

export {
  AddAttachmentsButton,
  ComposerDictationButton,
  ComposerPrimaryButton,
  type ComposerPrimaryButtonProps,
} from './composer/ComposerButtons.js';
export {
  type ComposerInputParams,
  type ComposerInputTrailingParams,
  type LeadingComposerParams,
  type MessageComposerFactory,
  type TrailingComposerParams,
} from './composer/composer-factory/types.js';
export { DefaultMessageComposerFactory } from './composer/composer-factory/defaults.js';
export {
  MessageComposer,
  type MessageComposerProps,
} from './composer/MessageComposer.js';
export { MessageComposerInputView } from './composer/MessageComposerInputView.js';
export {
  type ComposerAttachment,
  type ComposerAttachmentStatus,
  MessageComposerState,
  type MessageComposerStateValue,
} from './composer/MessageComposerState.js';
export { ChatOptionsList } from './composer/chat-options/ChatOptionsList.js';
export {
  type ComposerPickerParams,
  MessageComposerPickerView,
} from './composer/chat-options/MessageComposerPickerView.js';
export {
  SelectedChatOptionChip,
  type SelectedChatOptionChipProps,
} from './composer/chat-options/SelectedChatOptionChip.js';
export { thinkHarderChatOption } from './composer/chat-options/thinkHarder.js';
export {
  SelectedAttachmentsRow,
  type SelectedAttachmentsRowProps,
} from './composer/SelectedAttachmentsRow.js';
export {
  DictationView,
  type DictationViewProps,
} from './composer/DictationView.js';
export {
  VoiceWaveform,
  type VoiceWaveformProps,
} from './composer/VoiceWaveform.js';
export {
  SpeechToTextButton,
  type SpeechToTextButtonProps,
} from './composer/SpeechToTextButton.js';
export {
  isDictationAvailable,
  useDictation,
  type UseDictationOptions,
} from './composer/useDictation.js';
export {
  SuggestionCardContent,
  type SuggestionContentProps,
} from './composer/suggestions/SuggestionCardContent.js';
export {
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
} from './composer/suggestions/SuggestionCardDeck.js';
export { type Starters, useStarters } from './composer/useStarters.js';

export * from './generative-ui/index.js';

export * from './i18n/index.js';
export * from './icons.js';

// What this package hands on from the views' shared core, one file per area.
export * from './shared/session.js';
export * from './shared/history.js';
export * from './shared/reasoning.js';
export * from './shared/message.js';
export * from './shared/tools.js';
export * from './shared/generative-ui.js';
export * from './shared/composer.js';

export {
  SessionCameraPreview,
  type SessionCameraPreviewProps,
} from './camera/SessionCameraPreview.js';
export { useSessionCamera } from './camera/useSessionCamera.js';
