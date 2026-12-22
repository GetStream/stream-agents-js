import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type { AgentHistoryItem, Tools } from '@stream-io/stream-agents';
import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  AgentHistoryLayout,
  AgentHistoryToggle,
  AgentHistoryView,
  AgentTranslationProvider,
  AIMarkdownPluginsProvider,
  popupSignIn,
  useAgentHistoryLayout,
  useAgentHistoryState,
} from '@stream-io/stream-agents-react';
import { aiChartsPlugin } from '@stream-io/stream-agents-react/plugins/charts';
import { aiCodePlugin } from '@stream-io/stream-agents-react/plugins/code';

import { Account } from './Account';
import { agents, Assistant, signIn } from './assistant';
import {
  useChatScreen,
  type ChatScreen,
  type ChatScreenDeps,
} from './chatScreen';
import { ChatView } from './ChatView';
import { messageOf } from './errors';
import { cardsInNewConversations, ReplyFormatMenu } from './ReplyFormatMenu';
import { deviceTools } from './deviceTools';
import { CloseIcon, IncognitoIcon, NewChatIcon } from './icons';
import { useStoredFlag, useTheme } from './layout';
import { useOpenConversation } from './openConversation';
import { scheduleReminders } from './reminders';
import { useStore } from './store';
import { JUNO_TRANSLATIONS, pageLanguage } from './strings';
import { ChatScreenContext } from './tripComponents';
import { VoiceMode } from './VoiceMode';

// Juno's replies draw charts and highlight code: the plugins the views opt into.
const MARKDOWN_PLUGINS = [aiChartsPlugin(), aiCodePlugin()];

/** The agent the page talks to: the same handle all along, which its history is kept for. */
const JUNO = agents.agent(Assistant.agentName);

/**
 * The conversation in front, and the ones there were in Stream's history sidebar beside it, or,
 * on a narrow window, over it.
 *
 * There is no agent picker. Reading the configs is server-side only, so a page cannot ask which
 * agents exist; it is told which one it talks to, in `Assistant.agentName`.
 */
export function App() {
  const [ready, setReady] = useState<'signing-in' | 'ready' | string>(
    'signing-in',
  );

  useEffect(() => {
    if (!Assistant.streamApiKey) return;
    scheduleReminders();
    signIn().then(
      () => setReady('ready'),
      (cause: unknown) => setReady(messageOf(cause)),
    );
  }, []);

  if (!Assistant.streamApiKey) {
    return (
      <Notice title="No Stream key yet">
        Put the STREAM_API_KEY the router runs with in <code>.env.local</code>,
        as <code>VITE_STREAM_API_KEY</code>.
      </Notice>
    );
  }
  if (ready === 'signing-in') {
    return (
      <Notice title="Connecting">Signing in as {Assistant.user.name}…</Notice>
    );
  }
  if (ready !== 'ready') {
    return <Notice title="Juno could not sign in">{ready}</Notice>;
  }
  return (
    <AgentTranslationProvider
      language={pageLanguage()}
      translations={JUNO_TRANSLATIONS}
    >
      <AIMarkdownPluginsProvider plugins={MARKDOWN_PLUGINS}>
        <Assistant_ />
      </AIMarkdownPluginsProvider>
    </AgentTranslationProvider>
  );
}

function Assistant_() {
  const tools = useMemo(() => deviceTools(), []);
  const deps = useMemo(() => screenDeps(tools, false), [tools]);
  // An incognito chat's session keeps nothing, so it is never listed, linked to or carried on.
  const incognitoDeps = useMemo(() => screenDeps(tools, true), [tools]);
  const [isIncognito, setIncognito] = useState(false);
  // Remembering is the app's: the layout only says when the sidebar is opened or closed.
  const [isCollapsed, setCollapsed] = useStoredFlag(
    'juno.sidebar-collapsed',
    false,
  );
  // Whether the starters are open as a list: the top bar's leading button closes them then.
  const [startersOpen, setStartersOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  /** The conversation open, or undefined for a new one. A link to one opens it. */
  const [selected, setSelected] = useState<string | undefined>(
    conversationInUrl,
  );
  // What the screen was opened for. It changes only when the person picks a conversation, so a
  // new conversation getting its session keeps the screen it was started on. `key` makes each
  // pick a screen of its own, a new conversation from a new one and an incognito one included.
  const [opening, setOpening] = useState<{ key: number }>({ key: 0 });

  // Followed by the history, which reads its list again as each reply ends.
  const [conversation, setConversation] = useState<AgentSessionState>();
  const history = useAgentHistoryState(JUNO, { conversation });
  const [found, setFound] = useState<AgentHistoryItem>();
  const { title, isGone } = useOpenConversation(history, selected, found);

  const open = (sessionId: string | undefined) => {
    setSelected(sessionId);
    setIncognito(false);
    setOpening(({ key }) => ({ key: key + 1 }));
  };

  /**
   * Starts a new chat that is kept nowhere, or leaves one for a new ordinary chat. What the
   * incognito chat said is gone once it is left.
   */
  const toggleIncognito = () => {
    setIncognito(!isIncognito);
    setOpening(({ key }) => ({ key: key + 1 }));
  };

  /**
   * Opens a conversation, or a new one, as a page of its own that Back returns from, or in place
   * of the current page when that one is gone.
   */
  const show = (
    sessionId: string | undefined,
    how: 'push' | 'replace' = 'push',
  ) => {
    open(sessionId);
    putConversationInUrl(sessionId, how);
  };

  // What the window's listeners and the open screen act on, kept current without subscribing
  // them again each render.
  const latest = useRef({ history, open, selected });
  latest.current = { history, open, selected };

  /**
   * Reads the list again where no reply ends for the history to follow: as a new conversation is
   * first used, which may be on a call, or left before its first reply is written, and as a call
   * is over, by when the router may have titled it.
   */
  const refresh = useCallback(() => void latest.current.history?.reload(), []);

  // A new conversation goes in the URL once it has a session, in place of the empty one it was
  // started on, so reloading or bookmarking it comes back to it.
  const started = (sessionId: string) => {
    setSelected(sessionId);
    putConversationInUrl(sessionId, 'replace');
    refresh();
  };

  useEffect(() => {
    // A page put away whole by the browser and brought back by Back left its conversation as it
    // went, so it opens it again rather than showing one whose session is closed.
    const reopen = (event: PageTransitionEvent) => {
      if (event.persisted) latest.current.open(latest.current.selected);
    };
    window.addEventListener('pageshow', reopen);
    return () => window.removeEventListener('pageshow', reopen);
  }, []);

  useEffect(() => {
    // Back and Forward go between the conversations opened, as between pages.
    const followUrl = () => {
      const sessionId = conversationInUrl();
      if (sessionId !== latest.current.selected) latest.current.open(sessionId);
    };
    window.addEventListener('popstate', followUrl);
    return () => window.removeEventListener('popstate', followUrl);
  }, []);

  useEffect(() => {
    // What a bookmark or a tab is called.
    document.title = title ? `${title} · Juno` : 'Juno';
  }, [title]);

  return (
    <AgentHistoryLayout
      defaultOpen={!isCollapsed}
      onOpenChange={(isOpen, { isOverlay }) => {
        // One over the conversation starts closed each time, so there is nothing to remember.
        if (!isOverlay) setCollapsed(!isOpen);
        // Conversations may have been started on another device since.
        if (isOpen) refresh();
      }}
      sidebar={
        history && (
          <AgentHistoryView
            footer={<Account onTheme={setTheme} theme={theme} />}
            // Asked for once the open conversation is deleted too: Back must not lead to it.
            onNewChat={() => show(undefined, isGone ? 'replace' : 'push')}
            onOpen={(item) => {
              const { items } = history.state.getLatestValue();
              // A search also finds those that the list has not loaded yet.
              setFound(
                items.some(({ id }) => id === item.id) ? undefined : item,
              );
              show(item.id);
            }}
            selectedId={selected}
            state={history}
          />
        )
      }
    >
      <Page
        isIncognito={isIncognito}
        // Offered on a new chat, as an incognito one is: a kept conversation can't become one.
        onIncognito={selected === undefined ? toggleIncognito : undefined}
        onNewChat={() => show(undefined)}
        onStartersClose={() => setStartersOpen(false)}
        startersOpen={startersOpen}
        title={title}
      >
        <ConversationPane
          deps={isIncognito ? incognitoDeps : deps}
          key={opening.key}
          onCallOver={refresh}
          onConversation={setConversation}
          onStarted={isIncognito ? () => undefined : started}
          onStartersOpenChange={setStartersOpen}
          startersOpen={startersOpen}
          sessionId={selected}
        />
      </Page>
    </AgentHistoryLayout>
  );
}

/** What the sidebar is beside, or over on a narrow window: the top bar and the conversation. */
function Page({
  title,
  isIncognito,
  onIncognito,
  onNewChat,
  startersOpen,
  onStartersClose,
  children,
}: {
  title: string | undefined;
  isIncognito: boolean;
  /** Goes into an incognito chat or out of it, or undefined where that is not offered. */
  onIncognito: (() => void) | undefined;
  onNewChat: () => void;
  startersOpen: boolean;
  onStartersClose: () => void;
  children: ReactNode;
}) {
  const layout = useAgentHistoryLayout();
  useSidebarShortcut();
  return (
    <div className={`main ${layout?.isOverlay ? 'narrow' : 'wide'}`}>
      <header className="top-bar">
        {/* While the starters are open as a list, the leading button closes them. */}
        {startersOpen ? (
          <button
            aria-label="Close suggestions"
            className="icon-button"
            onClick={onStartersClose}
            type="button"
          >
            <CloseIcon />
          </button>
        ) : (
          <AgentHistoryToggle />
        )}
        <h1>{isIncognito ? 'Incognito chat' : (title ?? 'Juno')}</h1>
        {/* The sidebar has its own while it is open. */}
        {!layout?.isOpen && (
          <button
            aria-label="New chat"
            className="icon-button"
            onClick={onNewChat}
            type="button"
          >
            <NewChatIcon />
          </button>
        )}
        {onIncognito && (
          <button
            aria-label="Incognito chat"
            aria-pressed={isIncognito}
            className="icon-button"
            onClick={onIncognito}
            title={
              isIncognito
                ? 'Leave incognito'
                : 'Incognito chat: not saved, nothing remembered'
            }
            type="button"
          >
            <IncognitoIcon />
          </button>
        )}
        <ReplyFormatMenu />
      </header>
      <main className="content">{children}</main>
    </div>
  );
}

/** Opens and closes the sidebar with Cmd+. or Ctrl+., which is the page's: the layout has no keys. */
function useSidebarShortcut() {
  const toggle = useAgentHistoryLayout()?.toggle;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '.' || event.altKey) return;
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      // Once for a press, however long the keys are held.
      if (!event.repeat) toggle?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggle]);
}

/**
 * The conversation in front: made once it mounts, and left when it unmounts, which a pick in the
 * list does by giving it another key, or when the page goes.
 */
function ConversationPane({
  sessionId,
  deps,
  onStarted,
  onConversation,
  onCallOver,
  onStartersOpenChange,
  startersOpen,
}: {
  sessionId: string | undefined;
  deps: ChatScreenDeps;
  onStarted: (sessionId: string) => void;
  /** Hears the conversation's state once it is made, and undefined as it is left. */
  onConversation: (state: AgentSessionState | undefined) => void;
  /** Hears voice mode close, or the conversation left during a call. */
  onCallOver: () => void;
  /** Whether the starters are open as a list, and what hears them open and close. */
  startersOpen: boolean;
  onStartersOpenChange: (open: boolean) => void;
}) {
  const screen = useChatScreen({ sessionId, deps, onStarted });

  useEffect(() => {
    if (!screen) return;
    const leave = () => screen.leave();
    window.addEventListener('pagehide', leave);
    onConversation(screen.state);
    return () => {
      window.removeEventListener('pagehide', leave);
      onConversation(undefined);
    };
  }, [screen, onConversation]);

  return screen ? (
    <OpenConversation
      onCallOver={onCallOver}
      onStartersOpenChange={onStartersOpenChange}
      screen={screen}
      startersOpen={startersOpen}
    />
  ) : null;
}

function OpenConversation({
  screen,
  onCallOver,
  onStartersOpenChange,
  startersOpen,
}: {
  screen: ChatScreen;
  onCallOver: () => void;
  startersOpen: boolean;
  onStartersOpenChange: (open: boolean) => void;
}) {
  const { session, isVoiceShown } = useStore(screen);
  useEffect(() => {
    if (isVoiceShown) return onCallOver;
  }, [isVoiceShown, onCallOver]);
  return (
    // A card the agent shows, in writing or on the call, can give the conversation's session a tool.
    <ChatScreenContext value={screen}>
      <ChatView
        onStartersOpenChange={onStartersOpenChange}
        screen={screen}
        startersOpen={startersOpen}
      />
      {/* Over the conversation in this pane on a wide window, over everything on a narrow one.
          Picking another conversation in the sidebar hangs up, as leaving this one does. */}
      {isVoiceShown && <VoiceMode session={session} screen={screen} />}
    </ChatScreenContext>
  );
}

/**
 * What every screen does with the router: carry a conversation on, or start one on the chat
 * model with sign-ins coming back here, with the page's tools; sign in a connector's call in a
 * popup; and join its call. An `incognito` one is started keeping nothing: no channel, no
 * transcript, no memories.
 */
function screenDeps(tools: Tools, incognito: boolean): ChatScreenDeps {
  const { sessions } = JUNO;
  return {
    open: (sessionId) =>
      sessionId
        ? // Handed back before its socket opens, so its channel shows while the router carries it on.
          sessions.attach(sessionId, { tools, start: false })
        : sessions.create({
            returnUrl: Assistant.returnUrl,
            tools,
            ...(incognito ? { incognito } : {}),
            // Off leaves the UI instructions the backend chose out of this conversation.
            ...(cardsInNewConversations() ? {} : { ui: false }),
          }),
    // Opens the sign-in page in a popup, which the router sends back to `connected.html`.
    signIn: popupSignIn(),
    incognito,
  };
}

/** The query parameter a conversation's link names it by. */
const CONVERSATION_PARAM = 'conversation';

/** The conversation the page's URL names, or undefined for a new one. */
function conversationInUrl(): string | undefined {
  return (
    new URLSearchParams(window.location.search).get(CONVERSATION_PARAM) ||
    undefined
  );
}

/**
 * Names a conversation, or none for a new one, in the page's URL: as a new history entry when it
 * was picked, or in place of the current one when a new conversation got its session.
 */
function putConversationInUrl(
  sessionId: string | undefined,
  how: 'push' | 'replace',
): void {
  const url = new URL(window.location.href);
  if ((url.searchParams.get(CONVERSATION_PARAM) || undefined) === sessionId)
    return;
  if (sessionId) {
    url.searchParams.set(CONVERSATION_PARAM, sessionId);
  } else {
    url.searchParams.delete(CONVERSATION_PARAM);
  }
  if (how === 'push') {
    window.history.pushState(null, '', url);
  } else {
    window.history.replaceState(null, '', url);
  }
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="notice">
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
