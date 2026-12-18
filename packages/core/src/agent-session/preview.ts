import type { StateStore } from '@stream-io/state-store';
import { ConfigurationError } from '../errors/index.js';
import type { Session } from '../session/session.js';
import { wait } from '../internal/abort.js';
import { IDLE, STREAMING } from './statuses.js';
import type {
  AgentSessionResponseOptions,
  AgentSessionStateValue,
  AIMessage,
  Driver,
} from './types.js';

/** A message as a preview writes it: everything it does not say left out. */
export function previewMessage(
  fields: Pick<AIMessage, 'id' | 'role'> &
    Partial<Omit<AIMessage, 'id' | 'role'>>,
): AIMessage {
  const text = fields.text ?? '';
  return Object.freeze({
    text,
    isGenerating: false,
    isPending: false,
    parts: text ? [Object.freeze({ type: 'text', text } as const)] : [],
    attachments: [],
    responseId: undefined,
    branch: undefined,
    resentFrom: undefined,
    createdAt: undefined,
    ...fields,
  });
}

/** The conversation a preview shows unless told another. */
export const PREVIEW_MESSAGES: readonly AIMessage[] = Object.freeze([
  previewMessage({
    id: 'preview-1',
    role: 'user',
    text: 'How do I show a conversation with an agent in React?',
  }),
  previewMessage({
    id: 'preview-2',
    role: 'assistant',
    text: 'Make an `AgentSessionState` and hand it to `AgentSessionView`:\n\n```tsx\nconst state = AgentSessionState.create(client.agent("support"));\n<AgentSessionView state={state} />\n```',
  }),
]);

/** How a preview answers unless told otherwise. */
export const previewReply = (question: string): Promise<string> =>
  Promise.resolve(
    `Preview reply to "${question}". Connect a client to talk to a live agent.`,
  );

/** How long a preview thinks before it writes, and how long each word takes, in milliseconds. */
const PREVIEW_THINKING_MS = 350;

const PREVIEW_WORD_MS = 28;

/** @internal An `AgentSessionState` with no session behind it: what the person asks shows, and `reply` answers it. */
export class PreviewDriver implements Driver {
  private replying: AbortController | undefined;
  private lastQuestion: string | undefined;
  private count = 0;

  constructor(
    private readonly state: StateStore<AgentSessionStateValue>,
    private readonly reply: ((question: string) => Promise<string>) | null,
  ) {}

  send(text: string, options: AgentSessionResponseOptions): void {
    const images = options.images ?? [];
    this.append(
      previewMessage({
        id: this.nextId(),
        role: 'user',
        text,
        attachments: images.map((image) =>
          Object.freeze({
            kind: 'image' as const,
            url: image.url,
            name: undefined,
            size: undefined,
            mimeType: 'image/*',
            extraData: {},
          }),
        ),
      }),
    );
    this.state.partialNext({ status: IDLE });
    this.answer(text || 'attachment');
  }

  open(): void {
    // A preview has nothing to open.
  }

  interrupt(): void {
    this.replying?.abort();
    this.replying = undefined;
    const { messages } = this.state.getLatestValue();
    const last = messages.at(-1);
    this.state.partialNext({
      status: IDLE,
      ...(last?.isGenerating
        ? {
            messages: [
              ...messages.slice(0, -1),
              Object.freeze({ ...last, isGenerating: false }),
            ],
          }
        : {}),
    });
  }

  retry(): void {
    this.state.partialNext({ status: IDLE });
    if (this.lastQuestion !== undefined) {
      this.answer(this.lastQuestion);
    }
  }

  clearError(): void {
    if (this.state.getLatestValue().status.kind === 'error') {
      this.state.partialNext({ status: IDLE });
    }
  }

  loadOlderMessages(): Promise<boolean> {
    return Promise.resolve(true);
  }
  decideTool(): void {}
  connectTool(): void {}
  declineToolAuthorization(): void {}

  canRegenerate(): boolean {
    return false;
  }

  canEdit(): boolean {
    return false;
  }

  regenerate(): void {}
  edit(): void {}
  switchBranch(): void {}

  sessionOnCall(): Promise<Session> {
    return Promise.reject(
      new ConfigurationError('a preview has no session to put on a call'),
    );
  }

  callLeft(): Promise<void> {
    // A preview has no call.
    return Promise.resolve();
  }

  /** Starts over with no messages. A preview has no other conversation to switch to. */
  reset(sessionId?: string): Promise<void> {
    if (sessionId !== undefined) {
      return Promise.reject(
        new ConfigurationError(
          'a preview has no session behind it, so it cannot switch to another conversation',
        ),
      );
    }
    this.replying?.abort();
    this.replying = undefined;
    this.lastQuestion = undefined;
    this.state.partialNext({
      messages: Object.freeze([]),
      hasMessages: false,
      status: IDLE,
      activeToolCalls: Object.freeze([]),
      isSwitchingBranch: false,
      ratings: Object.freeze({}),
    });
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.replying?.abort();
    this.replying = undefined;
    return Promise.resolve();
  }

  private nextId(): string {
    this.count += 1;
    return `preview-${this.state.getLatestValue().messages.length + this.count}`;
  }

  private append(message: AIMessage): void {
    const messages = [...this.state.getLatestValue().messages, message];
    this.state.partialNext({ messages, hasMessages: true });
  }

  /** Thinks a moment, then writes `reply`'s answer a word at a time. */
  private answer(question: string): void {
    const reply = this.reply;
    if (!reply) {
      return;
    }
    this.lastQuestion = question;
    this.replying?.abort();
    const replying = new AbortController();
    this.replying = replying;
    const { signal } = replying;
    void (async () => {
      try {
        this.state.partialNext({
          status: Object.freeze({ kind: 'thinking', label: undefined }),
        });
        await wait(PREVIEW_THINKING_MS, signal);
        const words = (await reply(question)).split(' ');
        if (signal.aborted) {
          return;
        }
        const id = this.nextId();
        this.append(
          previewMessage({ id, role: 'assistant', isGenerating: true }),
        );
        this.state.partialNext({ status: STREAMING });
        let text = '';
        for (const [index, word] of words.entries()) {
          if (signal.aborted) {
            return;
          }
          text += (index === 0 ? '' : ' ') + word;
          const { messages } = this.state.getLatestValue();
          const last = messages.at(-1);
          if (last?.id !== id) {
            return;
          }
          const written = previewMessage({
            id,
            role: 'assistant',
            text,
            isGenerating: index < words.length - 1,
          });
          this.state.partialNext({
            messages: [...messages.slice(0, -1), written],
          });
          await wait(PREVIEW_WORD_MS, signal);
        }
        this.state.partialNext({ status: IDLE });
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        const cause = error instanceof Error ? error : new Error(String(error));
        this.state.partialNext({
          status: Object.freeze({
            kind: 'error',
            message: cause.message,
            cause,
            canRetry: true,
          }),
        });
      }
    })();
  }
}
