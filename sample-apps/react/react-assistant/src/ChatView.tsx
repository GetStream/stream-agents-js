import type {
  AgentSessionStateValue,
  ToolPart,
} from '@stream-io/stream-agents/chat';
import { useStateStore } from '@stream-io/stream-agents/react';
import {
  type AgentSessionComponentFactory,
  AgentSessionView,
  AIReplyActionsView,
  aiUIActionJSON,
  AIUIHost,
  AssistantMessageItem,
  type AssistantMessageParams,
  DefaultSessionEmptyState,
  isAnswering,
  MessageComposer,
  type MessageComposerProps,
  type MessageListActions,
  taskPlanViews,
  thinkHarderChatOption,
  useAgentTranslation,
  userQuestionViews,
} from '@stream-io/stream-agents-react';
import type { Suggestion } from '@stream-io/stream-agents/react';
import {
  useVoicePermission,
  VoiceCallBar,
} from '@stream-io/stream-agents-react/voice';
import { VoiceState } from '@stream-io/stream-agents/voice';
import { createA2UIRenderer } from '@stream-io/stream-agents-react/a2ui';
import { createOpenUIRenderer } from '@stream-io/stream-agents-react/openui';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { ChatScreen } from './chatScreen';
import { plans, questions } from './deviceTools';
import { messageOf } from './errors';
import { useStore } from './store';
import { ChatScreenContext, tripComponents } from './tripComponents';

const STARTERS: readonly Suggestion[] = [
  {
    title: "What's on my calendar today?",
    actionTitle: 'Check my calendar',
    description: "List today's meetings with their times",
    icon: <StarterIcon d="M4 7h16M8 3v4M16 3v4M5 5h14v15H5z" />,
  },
  {
    title: 'Remind me to call mum at 6pm',
    actionTitle: 'Set the reminder',
    description: 'A reminder with an alert when it is due',
    icon: (
      <StarterIcon d="M12 8v4l2.5 2.5M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
    ),
  },
  {
    title: 'Plan a weekend in Lisbon',
    actionTitle: 'Plan it',
    description: 'Where to stay, eat and wander, day by day',
    icon: (
      <StarterIcon d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />
    ),
  },
  {
    title: 'What should I cook tonight?',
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

/** Regenerating and editing, which the state offers only where there are versions to keep. */
const ACTIONS: MessageListActions = ['regenerate', 'rate', 'edit'];

/** What a card in the conversation asked and could not send, for the line over the composer. */
const UnsentContext = createContext<string | undefined>(undefined);

/**
 * One conversation, as Stream's `AgentSessionView` shows it: the messages, the composer with the
 * way into voice mode, and what shows while the session opens, fails or is offline.
 *
 * Everything about the conversation is the SDK's `AgentSessionState` (`screen.state`): the
 * question on its way, whether the agent thinks or writes, an error with a way to try again, the
 * reply actions and the Send button turning into Stop. What is Juno's own goes in the view's slots
 * (`COMPONENTS`).
 */
export function ChatView({ screen }: { screen: ChatScreen }) {
  const { ui, unsent } = useGeneratedUI(screen);
  const { revealTurnId } = useStore(screen);
  return (
    <UnsentContext value={unsent}>
      <AgentSessionView
        actions={ACTIONS}
        className="chat"
        componentFactory={COMPONENTS}
        revealTurnId={revealTurnId}
        state={screen.state}
        suggestions={STARTERS}
        ui={ui}
      />
    </UnsentContext>
  );
}

/** The call, over the chat while voice mode is closed: a press goes back to it. */
function CallBar() {
  const screen = useContext(ChatScreenContext)!;
  const { isVoiceShown } = useStore(screen);
  return (
    <VoiceCallBar
      isVisible={!isVoiceShown}
      onOpenCall={() => screen.openCall()}
      voice={VoiceState.forSession(screen.state)}
    />
  );
}

/**
 * The composer, with Think harder and voice mode, under a line saying what of the page's own
 * failed. Why the session could not open, or a question failed, the view says itself.
 */
function Composer(props: MessageComposerProps) {
  const { composerState } = props;
  const screen = useContext(ChatScreenContext)!;
  const { failure, isVoiceShown, voice } = useStore(screen);
  const { dialog, ensure } = useVoicePermission({ title: 'Juno' });
  const unsent = useContext(UnsentContext);
  const { t } = useAgentTranslation();
  // The short title keeps the picked option from crowding the composer on a phone.
  const chatOptions = useMemo(
    () => [{ ...thinkHarderChatOption(t), shortTitle: 'Think' }],
    [t],
  );

  // A new conversation opens its session while its first question is written.
  useEffect(
    () =>
      composerState?.subscribe(() =>
        screen.draftChanged(composerState.getSnapshot().text),
      ),
    [composerState, screen],
  );

  // Back from the call, which goes on: the person came to write.
  const isBeside = !!voice && !isVoiceShown;
  useEffect(() => {
    if (isBeside) composerState?.focus();
  }, [composerState, isBeside]);

  // The call is over: its button that had the focus is gone or going. Focus elsewhere stays.
  const wasOnCall = useRef(false);
  useEffect(() => {
    const isOver = wasOnCall.current && !voice;
    wasOnCall.current = !!voice;
    const focused = document.activeElement;
    if (
      isOver &&
      (!focused || focused === document.body || focused.closest('[inert]'))
    ) {
      composerState?.focus();
    }
  }, [composerState, voice]);

  const talk = async () => {
    if (await ensure()) await screen.talk();
  };

  return (
    <>
      {dialog}
      {(failure ?? unsent) && (
        <p className="failure-pill">{failure ?? unsent}</p>
      )}
      <MessageComposer
        {...props}
        chatOptions={chatOptions}
        onStartVoice={() => void talk()}
      />
    </>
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

/** What a conversation shows before anything is said. */
function Empty() {
  return useContext(ChatScreenContext)?.incognito ? (
    <IncognitoWelcome />
  ) : (
    <DefaultSessionEmptyState />
  );
}

/**
 * What shows while a session opens: where a listed conversation's messages will be, until they are
 * read. They show while the session comes back on the router, and nothing covers them meanwhile: a
 * question asked then is sent once it is ready.
 */
function Connecting() {
  const screen = useContext(ChatScreenContext)!;
  const { hasMessages } = useStateStore(screen.state.state, messagesOf);
  return hasMessages ? null : <LoadingConversation />;
}

const messagesOf = ({ hasMessages }: AgentSessionStateValue) => ({
  hasMessages,
});

const COMPONENTS: Partial<AgentSessionComponentFactory> = {
  AssistantMessage: JunoReply,
  ConnectingView: Connecting,
  EmptyView: Empty,
  MessageComposer: Composer,
  ReplyActions: AIReplyActionsView,
  TopBar: CallBar,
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
