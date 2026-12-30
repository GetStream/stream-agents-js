import type { PropsWithChildren } from 'react';
import React, { useEffect, useMemo, useState } from 'react';

import type {
  AgentHistoryItem,
  AgentHistoryState,
} from '@stream-io/stream-agents';
import type { AgentSessionStateValue } from '@stream-io/stream-agents/chat';
import {
  useStableCallback,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  authSessionSignIn,
  useAgentHistoryState,
} from '@stream-io/stream-agents-react-native';

import { agents, agentSessions, assistant, streamToken } from '../agent/agents';
import { AgentConfig } from '../agent/config';
import { Conversation, type ConversationDeps } from '../agent/conversation';
import { deviceTools } from '../agent/deviceTools';
import { formatSaved } from '../agent/replyFormat';
import { useOpenItem } from './useOpenItem';

// Where a sign-in comes back to: the app's own scheme, which the web auth session hands back.
// The router takes only https or a native app's own scheme in reverse domain form (RFC 8252).
const SIGN_IN_SCHEME = 'io.getstream.expochatgptsample';
const SIGN_IN_RETURN_URL = `${SIGN_IN_SCHEME}://sign-in`;

// Carries a conversation on, or creates one, with the phone's tools declared on it. A connector's
// sign-in opens in the web auth session.
const deps: ConversationDeps = {
  open: (sessionId) =>
    sessionId
      ? // Handed back before its socket opens, so its channel shows while the router carries it on.
        agentSessions().attach(sessionId, {
          interim: true,
          start: false,
          tools: deviceTools(),
        })
      : // A conversation keeps the format it starts with: one changing in Settings goes first.
        formatSaved().then(() =>
          agentSessions().create({
            // A voice call shows the person's words as they say them.
            interim: true,
            return_url: SIGN_IN_RETURN_URL,
            tools: deviceTools(),
          }),
        ),
  signIn: authSessionSignIn({ callbackScheme: SIGN_IN_SCHEME }),
};

export type AppContextValue = {
  /** The open conversation: its messages, what the agent is doing, and what the person does in it. */
  conversation: Conversation | undefined;
  /** Why the router couldn't be signed in to. */
  failure: string | undefined;
  /** The person's conversations with the agent, once they are signed in. */
  history: AgentHistoryState | undefined;
  /** The open conversation as the history has it, or `undefined` until it is in there. */
  openItem: AgentHistoryItem | undefined;
  /** The open conversation's session id, or `undefined` for a new one that wasn't asked anything. */
  sessionId: string | undefined;
  /** Carries on a conversation of the history. */
  openConversation: (item: AgentHistoryItem) => void;
  /** Whether the person asked for the new conversation, whose composer then takes the focus. */
  startsWriting: boolean;
  /**
   * Starts a new conversation. The router creates it with its first question. With `write` the
   * person is about to write it, so the keyboard comes up.
   */
  startConversation: (options?: { write?: boolean }) => void;
};

export const AppContext = React.createContext<AppContextValue>({
  conversation: undefined,
  failure: undefined,
  history: undefined,
  openConversation: () => {},
  openItem: undefined,
  sessionId: undefined,
  startConversation: () => {},
  startsWriting: false,
});

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * The conversation the provider shows: the one to carry on, or none for a new one. Each one shown
 * has a `key` of its own, so a new conversation started from a new one is another conversation.
 */
type Target = { key: number; sessionId?: string; write?: boolean };

/** The conversation made for the target with `key`. */
type MadeFor = { key: number; conversation: Conversation };

/** The session, for a selector. */
const sessionOf = ({ session }: AgentSessionStateValue) => ({ session });

export const AppProvider = ({ children }: PropsWithChildren) => {
  const [target, setTarget] = useState<Target>({ key: 0 });
  const [madeFor, setMadeFor] = useState<MadeFor>();
  const [failure, setFailure] = useState<string>();
  // Until the router knows who this is a request has no user, and in proxy mode the router takes
  // it for the backend's, which sees everybody's conversations.
  const [isReady, setIsReady] = useState(false);
  const [found, setFound] = useState<AgentHistoryItem>();
  const listChanged = useStableCallback(() => void history?.reload());

  // The conversation shown, made once the router knows who this is, and left when another is
  // picked. Made in an effect and left in its cleanup, so StrictMode's second mount makes a fresh
  // one. A new conversation joins the drawer once it is used.
  useEffect(() => {
    if (!isReady) return;
    const conversation = new Conversation(target.sessionId, deps, listChanged);
    setMadeFor({ conversation, key: target.key });
    return () => conversation.leave();
  }, [isReady, listChanged, target]);

  // The one made for the target shown, not the one before it while that is let go of.
  const conversation =
    madeFor?.key === target.key ? madeFor.conversation : undefined;
  const session = useStateStore(conversation?.state.state, sessionOf)?.session;
  const history = useAgentHistoryState(isReady ? assistant : undefined, {
    conversation: conversation?.state,
  });

  // A new conversation is only shown: the router creates it with its first question, so one
  // that is never asked anything isn't left in the drawer.
  const startConversation = useStableCallback(
    ({ write = false }: { write?: boolean } = {}) => {
      setTarget(({ key }) => ({ key: key + 1, write }));
    },
  );
  const startsWriting = target.write === true;

  const sessionId = session?.id ?? target.sessionId;
  const openItem = useOpenItem(history, sessionId, found);
  const openConversation = useStableCallback((item: AgentHistoryItem) => {
    if (item.id === sessionId) {
      return;
    }
    setFound(item);
    setTarget(({ key }) => ({ key: key + 1, sessionId: item.id }));
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // The router and Stream Chat as the same user: the SDK connects the chat client itself.
        await agents.setUser(AgentConfig.user, streamToken);
        if (!cancelled) {
          setIsReady(true);
        }
      } catch (error) {
        setFailure(messageOf(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const contextValue = useMemo(
    () => ({
      conversation,
      failure,
      history,
      openConversation,
      openItem,
      sessionId,
      startConversation,
      startsWriting,
    }),
    [
      conversation,
      failure,
      history,
      openConversation,
      openItem,
      sessionId,
      startConversation,
      startsWriting,
    ],
  );

  return (
    <AppContext.Provider value={contextValue}>{children}</AppContext.Provider>
  );
};

export const useAppContext = () => React.useContext(AppContext);
