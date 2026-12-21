import type {
  AgentSessionStateValue,
  ToolPart,
} from '@stream-io/stream-agents/chat';
import { sendSuggestion, useStateStore } from '@stream-io/stream-agents/react';
import {
  AIReplyActionsView,
  AIUIHost,
  aiUIActionJSON,
  AssistantMessageItem,
  DefaultSessionEmptyState,
  isAnswering,
  MessageComposer,
  MessageComposerState,
  MessageList,
  SuggestionCardDeck,
  taskPlanViews,
  userQuestionViews,
  useStarters,
  type AgentSessionComponentFactory,
  type AssistantMessageParams,
  type ChatOption,
  type MessageListActions,
} from '@stream-io/stream-agents-react';
import type { Suggestion } from '@stream-io/stream-agents/react';
import { createA2UIRenderer } from '@stream-io/stream-agents-react/a2ui';
import { createOpenUIRenderer } from '@stream-io/stream-agents-react/openui';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { ChatScreen } from './chatScreen';
import { plans, questions } from './deviceTools';
import { messageOf } from './errors';
import { useStore } from './store';
import { ChatScreenContext, tripComponents } from './tripComponents';

const STARTERS: readonly Suggestion[] = [
  {
    title: "What's on my calendar today?",
    shortTitle: 'Calendar',
    actionTitle: 'Check my calendar',
    description: "List today's meetings with their times",
    icon: <StarterIcon d="M4 7h16M8 3v4M16 3v4M5 5h14v15H5z" />,
  },
  {
    title: 'Remind me to call mum at 6pm',
    shortTitle: 'Reminder',
    actionTitle: 'Set the reminder',
    description: 'A reminder with an alert when it is due',
    icon: (
      <StarterIcon d="M12 8v4l2.5 2.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
    ),
  },
  {
    title: 'Plan a weekend in Lisbon',
    shortTitle: 'Lisbon weekend',
    actionTitle: 'Plan it',
    description: 'Where to stay, eat and wander, day by day',
    icon: (
      <StarterIcon d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />
    ),
  },
  {
    title: 'What should I cook tonight?',
    shortTitle: 'Dinner',
    actionTitle: 'Find a recipe',
    description: "Ideas from what's quick and in season",
    icon: (
      <StarterIcon d="M5 11h14a7 7 0 0 1-14 0zM8 7c0-1.5 1-2 1-3M12 7c0-1.5 1-2 1-3M16 7c0-1.5 1-2 1-3" />
    ),
  },
];

/** A starter's icon: a line drawing on Stream's 24 grid. */
function StarterIcon({ d }: { d: string }) {
  return (
    <svg aria-hidden height="20" viewBox="0 0 24 24" width="20">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </svg>
  );
}

/** The composer's way to ask with more time to reason. */
export const THINK_HARDER: ChatOption = {
  id: 'think_harder',
  title: 'Think harder',
  description: 'More time to reason before answering',
  shortTitle: 'Think',
  reasoningEffort: 'high',
};

const CHAT_OPTIONS: readonly ChatOption[] = [THINK_HARDER];

/** Regenerating and editing, which the state offers only where there are versions to keep. */
const ACTIONS: MessageListActions = ['regenerate', 'rate', 'edit'];

const shown = ({
  connection,
  hasMessages,
  status,
}: AgentSessionStateValue) => ({ connection, hasMessages, status });

/**
 * One conversation: the messages, the composer floating over the bottom of them, and the way into
 * voice mode.
 *
 * Everything about the conversation is the SDK's `AgentSessionState` (`screen.state`): the
 * question on its way, whether the agent thinks or writes, an error with a way to try again, the
 * reply actions and the Send button turning into Stop. Stream's views show it.
 */
export function ChatView({
  screen,
  onStartersOpenChange,
  startersOpen,
}: {
  screen: ChatScreen;
  /** Whether the starters are open as a list, such as to close them from the top bar. */
  startersOpen?: boolean;
  /** Hears the starters open into their list and close. */
  onStartersOpenChange?: (open: boolean) => void;
}) {
  const { state } = screen;
  const { failure: screenFailure } = useStore(screen);
  const { connection, hasMessages, status } = useStateStore(state.state, shown);
  const [barHeight, setBarHeight] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const { ui, unsent } = useGeneratedUI(screen);
  const [composer] = useState(() => new MessageComposerState());
  // A starter picked goes into the composer, to send as it is or change first; the starters
  // step aside for a question of the person's own.
  const starters = useStarters(composer, STARTERS);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setBarHeight(element.offsetHeight),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A new conversation opens its session while its first question is written.
  useEffect(
    () =>
      composer.subscribe(() =>
        screen.draftChanged(composer.getSnapshot().text),
      ),
    [composer, screen],
  );

  const isWelcoming =
    !hasMessages && (!screen.carriesOn || connection.kind === 'ready');
  const hasStarters = isWelcoming && starters.suggestions.length > 0;
  // Starters that go, with the conversation or as they step aside, are no longer open.
  useEffect(() => {
    if (!hasStarters) return undefined;
    return () => onStartersOpenChange?.(false);
  }, [hasStarters, onStartersOpenChange]);
  // A question that failed says why itself, with Try again, under the conversation.
  const openFailure =
    connection.kind === 'failed' && status.kind !== 'error'
      ? connection.message
      : undefined;

  return (
    <div className="chat str-agents">
      <MessageList
        actions={ACTIONS}
        bottomInset={barHeight}
        componentFactory={COMPONENTS}
        state={state}
        // The starters sit under the greeting, and their list unfolds below them.
        suggestionsView={
          hasStarters ? (
            <SuggestionCardDeck
              {...starters}
              isExpanded={startersOpen}
              onExpandedChange={onStartersOpenChange}
              onSuggestionSend={(prompt) =>
                sendSuggestion(state, composer, prompt)
              }
              opens="down"
            />
          ) : undefined
        }
        ui={ui}
      />
      {/* The conversation fades away under the composer, rather than stopping at a hairline. */}
      <div className="composer-bar" ref={bar}>
        {(screenFailure ?? unsent) && (
          <p className="failure-pill">{screenFailure ?? unsent}</p>
        )}
        {!screenFailure && !unsent && openFailure && (
          <p className="failure-pill">
            {openFailure}{' '}
            <button
              className="link-button"
              onClick={() => state.retry()}
              type="button"
            >
              Try again
            </button>
          </p>
        )}
        <MessageComposer
          chatOptions={CHAT_OPTIONS}
          composerState={composer}
          onStartVoice={() => void screen.talk()}
          state={state}
        />
      </div>
    </div>
  );
}

/**
 * The UI the agent writes for a reply, in place of its text: A2UI or OpenUI, with the app's own
 * trip components beside each format's own. What the person does in it is their next question,
 * in their words, carrying the action, so it shows at once like anything they ask. One the screen
 * can't send yet, while the agent still answers, fails, and says why where a failed question
 * does, rather than doing nothing.
 */
function useGeneratedUI(screen: ChatScreen): {
  ui: AIUIHost;
  unsent: string | undefined;
} {
  const [unsent, setUnsent] = useState<string>();
  const ui = useMemo(
    () =>
      new AIUIHost({
        components: tripComponents,
        renderers: [createA2UIRenderer(), createOpenUIRenderer()],
        onError: (error) => setUnsent(messageOf(error)),
        send: async (action) => {
          setUnsent(undefined);
          const { state } = screen;
          if (isAnswering(state.state.getLatestValue().status)) {
            throw new Error(
              `"${action.label}" wasn't sent: Juno is still answering. Try again once it's done.`,
            );
          }
          state.createResponse(action.label, {
            uiAction: aiUIActionJSON(action),
          });
        },
      }),
    [screen],
  );
  // It no longer applies once the agent has answered.
  const answering = useStateStore(screen.state.state, answeringOf).answering;
  useEffect(() => {
    if (!answering) setUnsent(undefined);
  }, [answering]);
  return { ui, unsent };
}

const answeringOf = ({ status }: AgentSessionStateValue) => ({
  answering: isAnswering(status),
});

/**
 * A reply, whose tools that ask first are answered as the person signed in here. The router
 * addresses a question to the person whose message the call answers, and the state shows it only
 * to them; the answer goes back over the session's socket, which is also what runs the tool once
 * it is allowed. A connector's sign-in opens in a popup, which the router sends back to this
 * page's origin once the account is connected (`popupSignIn`).
 */
function JunoReply(props: AssistantMessageParams) {
  const { parts, state } = props;
  return (
    <AssistantMessageItem
      {...props}
      onDecideTool={(toolCallId, allowed) => {
        const call = parts.find(
          (part): part is ToolPart =>
            part.type === 'tool' && part.call.id === toolCallId,
        )?.call;
        // A reminder alerts with a notification, which a browser lets a page ask for only in a
        // click: this is that click.
        if (
          allowed &&
          call?.name === 'add_reminder' &&
          'Notification' in window &&
          Notification.permission === 'default'
        ) {
          void Notification.requestPermission();
        }
        state?.decideTool(toolCallId, allowed);
      }}
    />
  );
}

/** What a conversation shows before anything is said, or while a listed one opens. */
function Empty() {
  const screen = useContext(ChatScreenContext);
  const { connection } = useStateStore(screen!.state.state, connectionOf);
  if (
    screen?.carriesOn &&
    (connection.kind === 'idle' || connection.kind === 'connecting')
  )
    return <LoadingConversation />;
  return screen?.incognito ? (
    <IncognitoWelcome />
  ) : (
    <DefaultSessionEmptyState />
  );
}

const connectionOf = ({ connection }: AgentSessionStateValue) => ({
  connection,
});

const COMPONENTS: Partial<AgentSessionComponentFactory> = {
  AssistantMessage: JunoReply,
  EmptyView: Empty,
  ReplyActions: AIReplyActionsView,
  // Juno's questions and plans, on cards of their own in its replies.
  ToolViews: { ...userQuestionViews(questions), ...taskPlanViews(plans) },
};

/** Where a conversation's messages will be, while it opens: the shape of a question and its answer. */
function LoadingConversation() {
  return (
    <div
      aria-label="Loading the conversation"
      className="loading-conversation"
      role="status"
    >
      <div className="skeleton skeleton-question" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-line short" />
      <div className="skeleton skeleton-question narrow" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton skeleton-line short" />
    </div>
  );
}

/** What an incognito chat shows before anything is said: what it keeps, which is nothing. */
function IncognitoWelcome() {
  return (
    <div className="welcome">
      <div className="welcome-icon" aria-hidden>
        ◌
      </div>
      <h2>Incognito chat</h2>
      <p>
        This chat won't be saved or listed, and Juno won't remember anything
        from it.
      </p>
    </div>
  );
}
