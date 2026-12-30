import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  AIThinkingClock,
  isAnswering,
  type MessageListActions,
  messageListShown,
  NO_MESSAGE_LIST_ACTIONS,
  useAIUIHostRefresh,
  useMessageListRows,
  useStateStore,
} from '@stream-io/stream-agents/react';
import { type ReactNode, useCallback, useMemo, useState } from 'react';

import type { MessageComposerState } from '../../composer/MessageComposerState';
import type { AIUIHost } from '../../generative-ui/AIUIHost';
import {
  type ReplyMarkdownOptions,
  ReplyMarkdownProvider,
} from '../../message/ReplyMarkdown';
import { type AgentSessionComponentFactory } from '../component-factory/types';
import {
  ComponentFactoryProvider,
  useComponentOverrides,
} from '../component-factory/context';
import {
  DefaultSessionEmptyState,
  DefaultSessionFooter,
} from '../SessionStates';
import { EditingComposerContext } from '../editing';
import { EmptyVoiceCalls } from '../VoiceCallStatusView';
import { AIChatList } from '../chat-list/AIChatList';
import { ListContext, type ListContextValue, type TurnFloor } from './context';
import { EmptyConversation } from './EmptyConversation';
import { renderRow } from './Row';
import { keyOf, typeOf, voiceCallsOf, withVoiceCalls } from './rows';

export type MessageListProps = {
  readonly state: AgentSessionState;
  /**
   * Shows the UI the agent writes for its replies in place of their text, with the renderers of
   * the formats it writes. Keep one host per conversation, for as long as it shows.
   *
   * The list reuses its rows for the UI too: an app's component keeping state of its own has to
   * start afresh for a new `context.messageId`.
   */
  readonly ui?: AIUIHost | undefined;
  /** What the person can do with the messages: none by default. */
  readonly actions?: MessageListActions | undefined;
  /**
   * The composer the person edits their questions in: `edit` puts a question's text there, and
   * sending it saves the edit. `AgentSessionView` passes its composer's. Without it, the default
   * `UserMessage` offers no edit button.
   */
  readonly composerState?: MessageComposerState | undefined;
  /** Whether passive tool call rows show. Approvals and sign-ins show either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /**
   * The slots to change, over those of the `AgentSessionView` around it.
   *
   * The list reuses its rows: a view scrolled out of sight renders another message next, so state
   * a view keeps of its own has to start afresh for a new `message.id` (such as with a `key`).
   */
  readonly componentFactory?: Partial<AgentSessionComponentFactory> | undefined;
  /**
   * Room left under the latest turn, for a composer floating over the bottom of the list. A new
   * question pins to the top of what is visible above it.
   */
  readonly bottomInset?: number | undefined;
  /**
   * Shown under `EmptyView` while the conversation is empty, such as the starters, as a
   * `SuggestionCardDeck`.
   */
  readonly suggestionsView?: ReactNode | undefined;
  /**
   * How far above the bottom of the screen the composer sits, such as above a tab bar. The
   * keyboard comes up over the list, which makes room for it below the latest turn (the room the
   * pinned question leaves takes it first), and covers it only as far as it rises past this. The
   * bottom safe area by default.
   */
  readonly keyboardOffset?: number | undefined;
  /**
   * How replies show their Markdown: what a link pressed opens, `simple-markdown` rules over the
   * defaults, and the most lines a paragraph shows. A custom `AssistantMessage` that shows its
   * text with `StreamingMessageView` gets them too.
   */
  readonly markdown?: ReplyMarkdownOptions | undefined;
};

/**
 * The conversation, laid out by turn: each of the person's questions starts a turn, with the
 * agent's reply under it.
 *
 * - A new question pins to the top of what is visible, and the reply writes out below it without
 *   moving what is on screen. The latest turn is at least as tall as the list.
 * - It opens at its end; older messages load as the person scrolls to its start, and what is on
 *   screen stays in place as they arrive.
 * - A button scrolls back to the latest message when the end is out of view.
 * - The person's question shows at once, and the agent thinks under it until its reply shows
 *   something. The `Footer` slot follows the latest turn.
 *
 * It needs react-native-keyboard-controller, with its `KeyboardProvider` above it.
 */
export const MessageList = (props: MessageListProps) =>
  props.componentFactory ? (
    <ComponentFactoryProvider componentFactory={props.componentFactory}>
      <MessageListContent {...props} />
    </ComponentFactoryProvider>
  ) : (
    <MessageListContent {...props} />
  );

const MessageListContent = ({
  actions = NO_MESSAGE_LIST_ACTIONS,
  bottomInset = 0,
  composerState,
  keyboardOffset,
  markdown,
  showToolCalls = true,
  state,
  suggestionsView,
  ui,
}: MessageListProps) => {
  const {
    EmptyView = DefaultSessionEmptyState,
    Footer = DefaultSessionFooter,
  } = useComponentOverrides();
  const {
    hasOlderMessages,
    isSwitchingBranch,
    messages: all,
    ratings,
    status,
  } = useStateStore(state.state, messageListShown);

  // Every reply's UI reaches its renderer before any row asks for its view, oldest first, whether
  // or not the row is on screen. The rows show again when the host says what one shows changed.
  const uiVersion = useAIUIHostRefresh(ui);
  ui?.receive(all);
  const canShowUI = useMemo(() => (ui ? ui.canShow.bind(ui) : undefined), [ui]);
  const [clock] = useState(() => new AIThinkingClock());
  const { anchorKey, rows } = useMessageListRows({
    canShowUI,
    clock,
    messages: all,
    status,
  });
  const { calls } = useStateStore(state.voiceCalls, voiceCallsOf);
  const data = useMemo(() => withVoiceCalls(rows, calls), [calls, rows]);
  const answering = isAnswering(status);
  const busy = answering || isSwitchingBranch;

  const latestTurnKey = useMemo(
    () => rows.find((row) => row.key === anchorKey)?.turnKey,
    [anchorKey, rows],
  );
  const turnFloor = useMemo<TurnFloor>(
    () => ({ heights: new Map(), turnKey: latestTurnKey }),
    [latestTurnKey],
  );

  const contextValue = useMemo<ListContextValue>(
    () => ({
      clock,
      offers: { actions, answering, busy, ratings, state },
      showToolCalls,
      turnFloor,
      ui,
      uiVersion,
    }),
    [
      actions,
      answering,
      busy,
      clock,
      ratings,
      showToolCalls,
      state,
      turnFloor,
      ui,
      uiVersion,
    ],
  );
  const loadOlder = useCallback(() => state.loadOlderMessages(), [state]);

  return (
    <EditingComposerContext.Provider value={composerState}>
      <ReplyMarkdownProvider options={markdown}>
        <ListContext.Provider value={contextValue}>
          <AIChatList
            anchorKey={anchorKey}
            bottomInset={bottomInset}
            data={data}
            emptyContent={
              // The footer can say why a first message isn't there, such as an error to retry.
              <EmptyConversation greeting={<EmptyView />}>
                <EmptyVoiceCalls state={state} />
                {suggestionsView}
                <Footer showToolCalls={showToolCalls} state={state} />
              </EmptyConversation>
            }
            getItemType={typeOf}
            keyboardOffset={keyboardOffset}
            keyExtractor={keyOf}
            loadOlderMessages={hasOlderMessages ? loadOlder : undefined}
            renderItem={renderRow}
            testID="ai-message-list"
          />
        </ListContext.Provider>
      </ReplyMarkdownProvider>
    </EditingComposerContext.Provider>
  );
};
