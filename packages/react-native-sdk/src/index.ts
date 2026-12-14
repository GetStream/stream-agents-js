// The views of a conversation with an agent in React Native, on `AgentSessionState` from
// `@stream-io/stream-agents/chat`: the counterpart of iOS's StreamAgentsUI.

// Reads the device's network from `@react-native-community/netinfo` when the app has it, so a
// conversation shows the device offline: React Native has no browser to say so.
import './internal/network';
import { registerCameraFrames } from './native/cameraFrames';

// The agent can look through the call's camera wherever this package is loaded, with nothing for
// the app to set up.
registerCameraFrames();

export {
  AgentSessionView,
  type AgentSessionViewProps,
} from './session/AgentSessionView';
export {
  type AgentSessionComponentFactory,
  ComponentFactoryProvider,
  type ConnectionFailedParams,
  type TopBarProps,
  DefaultAgentSessionComponentFactory,
  useComponentFactory,
} from './session/AgentSessionComponentFactory';
export { MessageList, type MessageListProps } from './session/MessageList';
export {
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
  type ComposerInputParams,
  type ComposerInputTrailingParams,
  DefaultMessageComposerFactory,
  type LeadingComposerParams,
  MessageComposer,
  type MessageComposerFactory,
  MessageComposerInputView,
  type MessageComposerProps,
  type TrailingComposerParams,
} from './composer/MessageComposer';
export {
  type ComposerAttachment,
  MessageComposerState,
  type MessageComposerStateValue,
} from './composer/MessageComposerState';
export {
  ChatOptionsList,
  type ComposerPickerParams,
  MessageComposerPickerView,
  SelectedChatOptionChip,
  type SelectedChatOptionChipProps,
  thinkHarderChatOption,
} from './composer/ChatOptions';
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
  SuggestionsView,
  type SuggestionsViewProps,
} from './composer/SuggestionsView';
export {
  SuggestionCardContent,
  type SuggestionCardState,
  type SuggestionContentProps,
  useSuggestionCard,
} from './composer/SuggestionCard';

export * from './dictation';

export * from './generative-ui/index';

export {
  type AgentStrings,
  AgentStringsProvider,
  type AgentStringsProviderProps,
  defaultAgentStrings,
  useAgentStrings,
} from './strings';
export {
  type AgentColors,
  type AgentShapes,
  type AgentTheme,
  AgentThemeProvider,
  type AgentThemeProviderProps,
  darkAgentTheme,
  type DeepPartial,
  defaultAgentTheme,
  mergeAgentTheme,
  useAgentTheme,
} from './theme';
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
export {
  network,
  type ForegroundReporter,
  type NetworkMonitor,
  type NetworkState,
  type NetworkStatusReporter,
} from '@stream-io/stream-agents';
export { appForeground, netInfoStatus } from './internal/network';
