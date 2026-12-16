// The views of a conversation with an agent, on `AgentSessionState` from
// `@stream-io/stream-agents/chat`: the counterpart of iOS's StreamAgentsUI.

export {
  AgentSessionView,
  type AgentSessionViewProps,
} from './session/AgentSessionView.js';
export {
  type AgentSessionComponentFactory,
  ComponentFactoryProvider,
  type ConnectionFailedParams,
  type ToolViewParams,
  type TopBarProps,
  DefaultAgentSessionComponentFactory,
  useComponentFactory,
} from './session/AgentSessionComponentFactory.js';
export { MessageList, type MessageListProps } from './session/MessageList.js';
export {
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
export {
  AttachmentLightbox,
  type AttachmentLightboxProps,
} from './message/AttachmentLightbox.js';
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

export {
  AIMarkdown,
  AIMarkdownImageUrlProvider,
  type AIMarkdownImageUrlProviderProps,
  type AIMarkdownProps,
} from './markdown/AIMarkdown.js';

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
  type ComposerInputParams,
  type ComposerInputTrailingParams,
  ComposerPrimaryButton,
  type ComposerPrimaryButtonProps,
  DefaultMessageComposerFactory,
  type LeadingComposerParams,
  MessageComposer,
  type MessageComposerFactory,
  MessageComposerInputView,
  type MessageComposerProps,
  type TrailingComposerParams,
} from './composer/MessageComposer.js';
export {
  type ComposerAttachment,
  type ComposerAttachmentStatus,
  MessageComposerState,
  type MessageComposerStateValue,
} from './composer/MessageComposerState.js';
export {
  ChatOptionsList,
  type ComposerPickerParams,
  MessageComposerPickerView,
  SelectedChatOptionChip,
  type SelectedChatOptionChipProps,
  thinkHarderChatOption,
} from './composer/ChatOptions.js';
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
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
  type SuggestionContentProps,
} from './composer/SuggestionCardDeck.js';
export { type Starters, useStarters } from './composer/useStarters.js';

export * from './generative-ui/index.js';

export {
  type AgentStrings,
  AgentStringsProvider,
  type AgentStringsProviderProps,
  defaultAgentStrings,
  useAgentStrings,
} from './strings.js';
export * from './icons.js';

// What this package hands on from the views' shared core, one file per area.
export * from './shared/session.js';
export * from './shared/reasoning.js';
export * from './shared/message.js';
export * from './shared/tools.js';
export * from './shared/generative-ui.js';
export * from './shared/composer.js';
