import { useEffect, useRef, useState } from 'react';

import { AgentChat } from '../../chat/agent-chat/agent-chat.js';
import {
  type AgentChatMessage,
  type OpenAgentSession,
} from '../../chat/agent-chat/types.js';
import { agentChatTransport } from '../../chat/transport/transport.js';
import {
  type AgentChatTransportOptions,
  type AgentTransport,
} from '../../chat/transport/types.js';
import type { AgentHandle } from '../../resources/handle.js';
import type { CreateSessionOptions } from '../../resources/sessions/types.js';
import { useAgentOwner } from './agent-owner.js';
import type { Tools } from '../../tools/tools.js';

/** Who answers a tool that asks before it runs, as Stream's AI components take it. */
export interface AgentConversationApprover {
  userId: string;
  clientId: string;
  decide(call: { readonly id: string }, allowed: boolean): Promise<void>;
}

/** What `useAgentConversation` makes a conversation from. */
export interface AgentConversationOptions<
  M extends AgentChatMessage,
  Message,
  Conversation,
> {
  /**
   * The conversation to carry on, or undefined for a new one. Another id makes another
   * conversation, but not the id a new conversation was given: passing that back keeps it.
   */
  sessionId?: string | undefined;
  /** The app's tools, which the session is opened with. */
  tools?: Tools;
  /**
   * What a new session is created with beside `tools`, such as `{ incognito: true }` or the
   * `returnUrl` a connector's sign-in comes back to.
   */
  session?: Omit<CreateSessionOptions, 'tools'>;
  /**
   * Opens the session in place of the agent's `sessions.attach` for an id and `sessions.create`
   * for none, which `tools` and `session` are then not used for: for an app that does something
   * first, or opens it in a way of its own.
   */
  open?: OpenAgentSession;
  /** How many messages are read at a time. */
  pageSize?: number;
  /**
   * The rest of `agentChatTransport`'s options: the photos the person picked as `images`, the
   * `reasoningEffort` a composer option asks for, and what the conversation says while skills run
   * (`workingText`) or when a reply fails (`failedText`).
   */
  transport?: Omit<AgentChatTransportOptions<M, Message>, 'adapt'>;
  /**
   * Makes a Stream message the kit's message: `fromStreamMessage<LocalMessage>` of
   * `stream-chat-react` or `stream-chat-expo`. Name the message type, since TypeScript reads none
   * off a generic function: it is the type of the chat's messages. A kit whose
   * `fromStreamMessage` is not generic, such as stream-chat-react 14, takes it as it is, or
   * wrapped to name `LocalMessage`. `reasoningText` is each reply's whole thinking.
   */
  adapt: (
    message: M,
    options: {
      reasoningText: (messageId: string, stepId: string) => string | undefined;
    },
  ) => Message;
  /**
   * Makes the kit's controller from the transport, and the approver when `approver` is given:
   * `(options) => new AIConversationController(options)`, with options of the app's own spread in.
   * `chat` is the conversation's, for what the app adds to them, such as an approver's
   * `authorizer` declining a sign-in on the chat's session.
   */
  controller: (
    options: {
      transport: AgentTransport<Message>;
      approver?: AgentConversationApprover;
    },
    chat: AgentChat<M>,
  ) => Conversation;
  /**
   * Who answers a tool that asks first: the signed-in user, and this install
   * (`AIClientIdentity.installId()`). The answer goes through `chat.decide`.
   */
  approver?: { userId: string; clientId: string };
}

/**
 * What `useAgentConversation` answers: the `AgentChat` and the kit's controller over it. A
 * function that takes the hook's answer names the message type only, as
 * `AgentConversation<LocalMessage>`.
 */
export interface AgentConversation<
  M extends AgentChatMessage = AgentChatMessage,
  Conversation = unknown,
> {
  readonly chat: AgentChat<M>;
  readonly conversation: Conversation;
}

/** A conversation the hook made, and what it was made for. */
interface Made<M extends AgentChatMessage, Conversation> {
  readonly owner: object;
  readonly agent: string;
  readonly sessionId: string | undefined;
  readonly value: AgentConversation<M, Conversation>;
}

/**
 * A conversation with an agent for Stream's AI components: an `AgentChat` that opens a session
 * of `agent` when it is first needed, and the kit's controller over it, made once the component
 * mounts and let go of when it unmounts, or when it is given another agent or session id.
 * Answers undefined until then. Import `@stream-io/stream-agents/chat` once in the app, which is
 * what reads the channel.
 *
 * A change of client, signed-in user, agent name or `sessionId` starts a new conversation.
 * Other options are read when one is made, so they need not be memoised. A new conversation
 * keeps going when the app passes back the id its session was given, as with a URL update.
 *
 * The hook closes the chat and disposes of the controller: an app ends a conversation by passing
 * another `sessionId`, or by unmounting the component, as with a React `key`. A chat the app
 * closes itself is not made again: the hook answers undefined until the agent or id changes.
 *
 * ```tsx
 * const agent = useAgentConversation(api.agent("my-agent"), {
 *   adapt: fromStreamMessage<LocalMessage>,
 *   controller: (options) => new AIConversationController(options),
 * });
 * return agent ? <AIConversation conversation={agent.conversation} /> : null;
 * ```
 */
export function useAgentConversation<
  M extends AgentChatMessage,
  Message,
  Conversation extends { dispose(): void },
>(
  agent: AgentHandle,
  options: AgentConversationOptions<M, Message, Conversation>,
): AgentConversation<M, Conversation> | undefined {
  const owner = useAgentOwner(agent);
  const { name } = agent;
  const { sessionId } = options;
  const held = useRef<Made<M, Conversation>>(undefined);
  const [made, setMade] = useState<Made<M, Conversation>>();
  useEffect(() => {
    const current = held.current;
    if (
      current &&
      !current.value.chat.isClosed &&
      current.owner === owner &&
      current.agent === name &&
      answersTo(current, sessionId)
    ) {
      if (current.sessionId !== sessionId) {
        held.current = { ...current, sessionId };
        setMade(held.current);
      }
      return;
    }
    if (current) {
      letGo(current);
    }
    const {
      tools,
      session,
      open,
      pageSize,
      transport: carried,
      adapt,
      approver,
    } = options;
    const opening = tools ? { tools } : {};
    const chat = new AgentChat<M>({
      sessionId,
      open:
        open ??
        ((id) =>
          id
            ? agent.sessions.attach(id, opening)
            : agent.sessions.create({ ...session, ...opening })),
      ...(pageSize === undefined ? {} : { pageSize }),
    });
    const transport = agentChatTransport(chat, {
      ...carried,
      adapt: (message, reasoningText) => adapt(message, { reasoningText }),
    });
    const conversation = options.controller(
      approver
        ? {
            transport,
            approver: {
              ...approver,
              decide: (call, allowed) => chat.decide(call.id, { allowed }),
            },
          }
        : { transport },
      chat,
    );
    held.current = {
      owner,
      agent: name,
      sessionId,
      value: { chat, conversation },
    };
    setMade(held.current);
    // Read the handle and options only when making a new conversation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, name, sessionId]);
  // Let go of on unmount only: another agent or id lets go of it above, unless it is kept. Once
  // let go of it is forgotten, so StrictMode's second mount makes a fresh one without letting
  // go of this one twice.
  useEffect(
    () => () => {
      if (held.current) {
        letGo(held.current);
        held.current = undefined;
      }
    },
    [],
  );
  // Until the effect has made the next one, the last conversation is another's, and let go of.
  return made &&
    !made.value.chat.isClosed &&
    made.owner === owner &&
    made.agent === name &&
    answersTo(made, sessionId)
    ? made.value
    : undefined;
}

/** Whether `made` is the conversation `sessionId` asks for: the one it was made for, or a new one's own. */
function answersTo<M extends AgentChatMessage>(
  made: Made<M, unknown>,
  sessionId: string | undefined,
): boolean {
  return (
    made.sessionId === sessionId ||
    (sessionId !== undefined && made.value.chat.id === sessionId)
  );
}

/**
 * Disposes of the controller and closes the chat, as leaving a conversation does. A chat the app
 * closed already is not closed again, but its controller is still disposed of.
 */
function letGo<M extends AgentChatMessage>(
  made: Made<M, { dispose(): void }>,
): void {
  made.value.conversation.dispose();
  if (!made.value.chat.isClosed) {
    void made.value.chat.close();
  }
}
