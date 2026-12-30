// The views of a conversation with an agent in React Native, on `AgentSessionState` from
// `@stream-io/stream-agents/chat`: the counterpart of iOS's StreamAgentsUI.

// Reads the device's network from `@react-native-community/netinfo` when the app has it, so a
// conversation shows the device offline: React Native has no browser to say so.
import './internal/network';

export {
  AgentSessionView,
  type AgentSessionViewProps,
} from './session/AgentSessionView';
export {
  type AgentSessionComponentFactory,
  type ConnectionFailedParams,
  type TopBarProps,
} from './session/component-factory/types';
export { ComponentFactoryProvider } from './session/component-factory/context';
export {
  DefaultAgentSessionComponentFactory,
  useComponentFactory,
} from './session/component-factory/defaults';
export {
  MessageList,
  type MessageListProps,
} from './session/message-list/MessageList';
export { OlderMessagesLoadingView } from './session/message-list/OlderMessagesLoadingView';
export { ScrollToLatestButton } from './session/message-list/ScrollToLatestButton';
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
} from './session/SessionStates';
export {
  VoiceCallStatusView,
  type VoiceCallStatusViewProps,
} from './session/VoiceCallStatusView';

export {
  UserMessageItem,
  type UserMessageItemProps,
} from './message/UserMessageItem';
export {
  AssistantMessageItem,
  type AssistantMessageItemProps,
} from './message/AssistantMessageItem';
export {
  AIMessagePartView,
  type AIMessagePartViewProps,
  UnsupportedPartView,
} from './message/AIMessagePartView';
export {
  AIBranchSwitcher,
  type AIBranchSwitcherProps,
} from './message/AIBranchSwitcher';
export {
  AIMessageAttachmentView,
  type AIMessageAttachmentViewProps,
} from './message/AIMessageAttachmentView';
export {
  MessageMediaView,
  type MessageMediaViewProps,
} from './message/MessageMediaView';
export { MediaViewer, type MediaViewerProps } from './message/MediaViewer';
export {
  AIReplyActionsView,
  type AIReplyActionsViewProps,
} from './message/AIReplyActionsView';
export {
  AITypingIndicatorView,
  type AITypingIndicatorViewProps,
} from './message/AITypingIndicatorView';
export { SourcesRow, type SourcesRowProps } from './message/SourcesRow';
export {
  StreamingMessageView,
  type StreamingMessageViewProps,
  type StreamingMessageViewRef,
} from './message/StreamingMessageView';

export {
  AIToolCallView,
  type AIToolCallViewProps,
} from './tools/AIToolCallView';
export {
  ToolApprovalCard,
  type ToolApprovalCardProps,
} from './tools/ToolApprovalCard';
export {
  ToolAuthorizationCard,
  type ToolAuthorizationCardProps,
} from './tools/ToolAuthorizationCard';
export {
  ToolCallsPanel,
  type ToolCallsPanelProps,
} from './tools/ToolCallsPanel';
export {
  authSessionSignIn,
  type AuthSessionSignInOptions,
} from './tools/authSessionSignIn';
export { AIClientIdentity } from './tools/AIClientIdentity';

export {
  AIThinkingView,
  type AIThinkingViewProps,
  StreamingReasoningView,
  type StreamingReasoningViewProps,
} from './reasoning/StreamingReasoningView';

export { AIMarkdown, type AIMarkdownProps } from './markdown/AIMarkdown';
export type { ReplyMarkdownOptions } from './message/ReplyMarkdown';
export type { MarkdownRules, MarkdownStyle } from './markdown/types';
export {
  type AICodeHighlighterProps,
  type AIMarkdownCodeBlockProps,
  type AIMarkdownCodeBlocks,
  type AIMarkdownPlugin,
  AIMarkdownPluginsProvider,
  type AIMarkdownPluginsProviderProps,
} from './markdown/plugins';

export {
  AddAttachmentsButton,
  ComposerDictationButton,
} from './composer/ComposerButtons';
export {
  type ComposerInputParams,
  type ComposerInputTrailingParams,
  type LeadingComposerParams,
  type MessageComposerFactory,
  type TrailingComposerParams,
} from './composer/composer-factory/types';
export { DefaultMessageComposerFactory } from './composer/composer-factory/defaults';
export {
  MessageComposer,
  type MessageComposerProps,
} from './composer/MessageComposer';
export { MessageComposerInputView } from './composer/MessageComposerInputView';
export {
  type ComposerAttachment,
  type ComposerAttachmentStatus,
  MessageComposerState,
  type MessageComposerStateValue,
} from './composer/MessageComposerState';
export { type Starters, useStarters } from './composer/useStarters';
export { ChatOptionsList } from './composer/chat-options/ChatOptionsList';
export {
  type ComposerPickerParams,
  MessageComposerPickerView,
} from './composer/chat-options/MessageComposerPickerView';
export {
  SelectedChatOptionChip,
  type SelectedChatOptionChipProps,
} from './composer/chat-options/SelectedChatOptionChip';
export { thinkHarderChatOption } from './composer/chat-options/thinkHarder';
export {
  SelectedAttachmentsRow,
  type SelectedAttachmentsRowProps,
} from './composer/SelectedAttachmentsRow';
export {
  DictationView,
  type DictationViewProps,
} from './composer/DictationView';
export {
  VoiceWaveform,
  type VoiceWaveformProps,
} from './composer/VoiceWaveform';
export {
  SpeechToTextButton,
  type SpeechToTextButtonProps,
} from './composer/SpeechToTextButton';
export {
  type ComposerDictation,
  useComposerDictation,
} from './composer/useComposerDictation';
export {
  SuggestionCardDeck,
  type SuggestionCardDeckProps,
} from './composer/suggestions/SuggestionCardDeck';
export {
  SuggestionCardContent,
  type SuggestionContentProps,
} from './composer/suggestions/SuggestionCardContent';
export {
  type SuggestionCardState,
  useSuggestionCard,
} from './composer/suggestions/context';

export {
  AgentHistoryView,
  type AgentHistoryViewProps,
} from './history/AgentHistoryView';
export {
  AgentHistoryMenuButton,
  type AgentHistoryMenuButtonProps,
} from './history/AgentHistoryMenuButton';
export {
  AgentHistoryToggle,
  type AgentHistoryToggleProps,
} from './history/AgentHistoryToggle';

export * from './dictation';

export * from './generative-ui/index';

export * from './i18n';
export {
  type AgentColors,
  type AgentShapes,
  type AgentTheme,
} from './theme/types';
export {
  AgentThemeProvider,
  type AgentThemeProviderProps,
  useAgentTheme,
} from './theme/context';
export { darkAgentTheme, defaultAgentTheme } from './theme/create';
export { type DeepPartial } from './internal/types';
export { mergeAgentTheme } from './theme/merge';
export {
  type AIIcon,
  type AIIconProps,
  type AIIcons,
  defaultAIIcons,
  useAIIcons,
} from './icons';

// What this package hands on from the views' shared core, one file per area.
export * from './shared/session';
export * from './shared/reasoning';
export * from './shared/message';
export * from './shared/tools';
export * from './shared/generative-ui';
export * from './shared/composer';
export * from './shared/history';
export {
  network,
  type ForegroundReporter,
  type NetworkMonitor,
  type NetworkState,
  type NetworkStatusReporter,
} from '@stream-io/stream-agents';
export { appForeground, netInfoStatus } from './internal/network';
