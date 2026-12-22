import type { StreamAgents } from '../../client/client.js';
import type { Schemas } from '../../client/client.js';
import { onArrival, onRetry } from '../../internal/request-hooks.js';
import { randomUUID } from '../../internal/ids.js';
import { AgentResponse } from './agent-response.js';
import type { CreateResponseOptions, WatchResponse } from './types.js';

/** How many turns are read per request while looking for the one a repeated question started. */
const RESPONSE_PAGE = 100;

/**
 * Creates a response under `options.requestId`, or under a fresh one.
 *
 * Not exported from the package: a dispatch worker answering an inbound message calls it with
 * that message's own request id, so the answer lands on it. `sending.arrived` hears once the
 * router may have acted on it (see `onArrival`), and `sending.signal` gives it up.
 */
export async function createResponse(
  client: StreamAgents,
  sessionId: string,
  text: string,
  options: CreateResponseOptions & { replaces?: string } = {},
  sending: {
    arrived?: () => void;
    signal?: AbortSignal;
    watch?: WatchResponse | undefined;
  } = {},
): Promise<AgentResponse> {
  const id = options.requestId || randomUUID();
  let resent = false;
  const live = sending.watch?.(id);
  const request = client.post('/v1/agents/sessions/{id}/responses', {
    path: { id: sessionId },
    // The request id is what the router answers once by, so sending it again is safe.
    idempotent: true,
    ...onRetry(() => {
      resent = true;
    }),
    ...(sending.arrived ? onArrival(sending.arrived) : {}),
    ...(sending.signal ? { signal: sending.signal } : {}),
    body: {
      text,
      ...(options.images?.length ? { images: options.images } : {}),
      ...(options.audio ? { audio: options.audio } : {}),
      ...(options.files?.length ? { files: options.files } : {}),
      ...(options.maxOutputTokens !== undefined
        ? { max_output_tokens: options.maxOutputTokens }
        : {}),
      ...(options.reasoningEffort
        ? { reasoning_effort: options.reasoningEffort }
        : {}),
      ...(options.uiAction && Object.keys(options.uiAction).length
        ? { ui_action: options.uiAction }
        : {}),
      ...(options.replaces ? { replaces: options.replaces } : {}),
      request_id: id,
    },
  });
  const created = await request.catch((cause: unknown) => {
    live?.detach();
    throw cause;
  });
  // A regenerate asks nothing to look its turn up by, and an edit's text may have been asked
  // before, so a lost answer to either is handed back as the router gave it, with no id.
  if (created.id || !resent || options.replaces) {
    return new AgentResponse(client, created, live);
  }
  // The router answers a question it already took with no id: the first send reached it and
  // only its answer was lost. The turn that send started is the latest one asking this.
  return new AgentResponse(
    client,
    (await startedBy(client, sessionId, text)) ?? created,
    live,
  );
}

/**
 * The latest turn on the session that asked `text`, or nothing when there is none or the
 * turns could not be read: the question was asked either way, so failing to name its turn
 * does not fail the asking.
 */
async function startedBy(
  client: StreamAgents,
  sessionId: string,
  text: string,
): Promise<Schemas['AgentResponse'] | undefined> {
  let latest: Schemas['AgentResponse'] | undefined;
  let cursor: string | undefined;
  try {
    do {
      const page = await client.get('/v1/agents/sessions/{id}/responses', {
        path: { id: sessionId },
        query: { limit: RESPONSE_PAGE, cursor },
      });
      for (const turn of page.items) {
        if (turn.said === text) {
          latest = turn;
        }
      }
      cursor = page.has_more ? page.next_cursor : undefined;
    } while (cursor);
  } catch {
    return undefined;
  }
  return latest;
}
