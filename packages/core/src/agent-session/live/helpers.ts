import type { AIMessage, MessageAttachment, ThinkingStatus } from '../types.js';
import { ConfigurationError, RouterError } from '../../errors/index.js';
import type {
  AudioSource,
  ImageSource,
} from '../../session/responses/types.js';
import type { Session } from '../../session/session.js';
import type { SessionState } from '../../session/state-types.js';
import type { Request } from './types.js';

/**
 * `session`, with its socket started when it was handed over unstarted (`attach` with
 * `start: false`). One opened with `watch: false` has no socket to start and is as it is.
 */
export async function started(session: Session): Promise<Session> {
  const { connection } = session.state.getLatestValue();
  if (connection.kind === 'disconnected' && connection.reason === 'unwatched') {
    try {
      await session.start();
    } catch (error) {
      if (!(error instanceof ConfigurationError)) {
        throw error;
      }
    }
  }
  return session;
}

/** What a conversation reads of its session's state for the calls of the answer under way. */
export const followed = ({
  turns,
  toolCalls,
  activity,
  connection,
}: SessionState) => ({ turns, toolCalls, activity, connection });

/** A reply with nothing in it yet. */
export function hasEmptyContent(message: AIMessage): boolean {
  return (
    message.role !== 'user' &&
    message.text === '' &&
    message.parts.length === 0 &&
    message.attachments.length === 0
  );
}

/** Whether a reply that was there is written anew: generating again, or changed. */
export function isRewritten(message: AIMessage, original: AIMessage): boolean {
  if (message === original) {
    return false;
  }
  return (
    (message.isGenerating && !original.isGenerating) ||
    message.text !== original.text ||
    JSON.stringify(message.parts) !== JSON.stringify(original.parts) ||
    JSON.stringify(message.attachments) !== JSON.stringify(original.attachments)
  );
}

/** The photos and voice note a question goes out with, as its message shows them. */
export function attachmentsOf(request: Request): MessageAttachment[] {
  const images = (request.attachments as readonly ImageSource[]).map((image) =>
    Object.freeze({
      kind: 'image' as const,
      url: image.url,
      name: undefined,
      size: undefined,
      mimeType: undefined,
      extraData: {},
    }),
  );
  const audio = request.custom?.['audio'] as AudioSource | undefined;
  return audio
    ? [
        ...images,
        Object.freeze({
          kind: 'audio' as const,
          url: audio.url,
          name: undefined,
          size: undefined,
          mimeType: undefined,
          extraData: {},
        }),
      ]
    : images;
}

/** The composer option a reasoning effort travels as. */
export function effortOf(
  effort: string | undefined,
): Pick<Request, 'chatOption'> {
  return effort ? { chatOption: { id: effort } } : {};
}

export function thinking(label: string | undefined): ThinkingStatus {
  return Object.freeze({ kind: 'thinking', label });
}

export function sameStatus(a: ThinkingStatus, b: ThinkingStatus): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'thinking' && b.kind === 'thinking') {
    return a.label === b.label;
  }
  if (a.kind === 'error' && b.kind === 'error') {
    return (
      a.message === b.message &&
      a.cause === b.cause &&
      a.canRetry === b.canRetry
    );
  }
  return true;
}

/** Whether a request never reached the router: the device's network, or the router, could not be reached. */
export function reachedNothing(error: unknown): boolean {
  return error instanceof RouterError && error.status === 0;
}
