import type {
  AIMessage,
  AIToolApproval,
  AIToolAuthorization,
  AIToolCall,
  AIToolCallStatus,
  MessageAttachment,
  MessageBranch,
  MessagePart,
  SourcePart,
  UIPart,
} from '../../agent-session/types.js';
import { millisecondsOf } from '../../internal/time.js';
import { supportBranchOf } from '../branches/marks.js';
import { messageField, turnIdOfMessage } from '../message-field.js';
import { intOf, nonBlank, objectOf, stringOf } from '../../internal/guards.js';
import { humanized } from './labels.js';
import { launchUrlOf, webPage } from './sign-in.js';
import { asksPerson, spokenByAgent, writtenByAgent } from './status.js';
import type { MessageReading } from './types.js';

/**
 * @internal How the Stream Chat messages of a conversation with an agent read as `AIMessage`s:
 * the router's steps on a reply (`ai_*` attachments), its text, its UI and the sources it cites,
 * as Swift's `AIMessage(_:userID:agentID:)` reads them. Shared by `AgentSessionState` and the
 * check `AgentChat.decide` makes, so a card offers an answer only where answering it is let through.
 */

/** The id the person's question shows under while it is on its way, whichever question it is. */
export const PENDING_MESSAGE_ID = '__pending_user_message__';

/** The newest version of a step (`v`) and of a reply's `ai_ui` field this SDK reads. */
const SUPPORTED_VERSION = 1;

/**
 * `message` as an `AIMessage`: each of its steps a part, in the order the agent took them, then
 * its text, its UI and the sources it cites. A call asks the person to allow it or to sign in
 * only where `asksPerson` says it is theirs to answer.
 */
export function aiMessageOf(
  message: object & { readonly id: string },
  reading: MessageReading,
): AIMessage {
  const assistant = messageField(message, 'ai_generated') === true;
  const text = stringOf(messageField(message, 'text')) ?? '';
  const raw = messageField(message, 'attachments');
  const attachments = Array.isArray(raw) ? (raw as unknown[]) : [];
  const parts: MessagePart[] = [];
  let position = -1;
  for (const attachment of attachments) {
    position += 1;
    if (typeof attachment !== 'object' || attachment === null) {
      continue;
    }
    const part = partOf(message, attachment, position, reading);
    if (part) {
      parts.push(part);
    }
  }
  if (text) {
    parts.push(Object.freeze({ type: 'text', text }));
  }
  // Generated UI can run the app's tools and mount its components, so only the agent's own reply
  // shows it: anybody in the channel can mark a message of theirs `ai_generated`.
  const fromAgent =
    reading.isTurn ||
    writtenByAgent(message, reading.agentId) ||
    spokenByAgent(message, reading);
  const ui =
    assistant && fromAgent ? uiOf(messageField(message, 'ai_ui')) : undefined;
  if (ui) {
    parts.push(ui);
  }
  parts.push(...sourcesOf(messageField(message, 'support_message')));
  const place = supportBranchOf(message);
  const resentFrom = stringOf(messageField(message, 'resent_from'));
  const at = millisecondsOf(messageField(message, 'created_at'));
  return Object.freeze({
    id: message.id,
    role: assistant ? 'assistant' : 'user',
    text,
    isGenerating: messageField(message, 'generating') === true,
    isPending: false,
    parts: Object.freeze(parts),
    attachments: Object.freeze(
      attachments.flatMap((attachment) => attachmentOf(attachment)),
    ),
    responseId: place?.responseId,
    branch:
      place && place.count > 1
        ? branchOf(place.index, place.count, place.of)
        : undefined,
    turnIds: assistant ? turnIdsOf(message) : undefined,
    resentFrom,
    createdAt: Number.isFinite(at) ? new Date(at) : undefined,
  });
}

/** The agent's turns a reply was written in: several only in a conversation kept in no channel. */
function turnIdsOf(message: object): readonly string[] | undefined {
  const ids = messageField(message, 'turn_ids');
  if (Array.isArray(ids)) {
    return Object.freeze(ids.filter((id) => typeof id === 'string'));
  }
  const id = turnIdOfMessage(message);
  return id === undefined ? undefined : Object.freeze([id]);
}

/** One attachment of a message as a part: a step the router wrote, or undefined for anything else. */
function partOf(
  message: object & { readonly id: string },
  attachment: object,
  position: number,
  reading: MessageReading,
): MessagePart | undefined {
  const type = messageField(attachment, 'type');
  if (typeof type !== 'string' || !type.startsWith('ai_')) {
    return undefined;
  }
  const id = stringOf(messageField(attachment, 'id')) ?? `${type}-${position}`;
  const version = intOf(messageField(attachment, 'v')) ?? 1;
  if (version <= SUPPORTED_VERSION && type === 'ai_reasoning') {
    const preview = stringOf(messageField(attachment, 'preview'));
    const summary = stringOf(messageField(attachment, 'summary'));
    return Object.freeze({
      type: 'reasoning',
      id,
      // The stored step keeps only an opening of its thinking; the whole came with the live updates.
      text: reading.reasoningText(message.id, id) || preview || summary || '',
      summary,
      isStreaming: messageField(attachment, 'status') === 'streaming',
      durationMs: intOf(messageField(attachment, 'duration_ms')),
    });
  }
  if (version <= SUPPORTED_VERSION && type === 'ai_tool_call') {
    return Object.freeze({
      type: 'tool',
      call: stepCallOf(message, attachment, id, reading),
    });
  }
  return Object.freeze({
    type: 'other',
    id,
    kind: type,
    payload: fieldsOf(attachment),
  });
}

/**
 * A call as its step on a reply shows it. Its question and its sign-in show only when the call is
 * the person's to answer here (`asksPerson`): a card for somebody else, or on a message the agent
 * did not write, offers nothing.
 */
function stepCallOf(
  message: object,
  step: object,
  id: string,
  reading: MessageReading,
): AIToolCall {
  const raw = stringOf(messageField(step, 'status')) ?? 'running';
  // A client tool waiting for its device to run it is, for the person, running.
  const status: AIToolCallStatus = raw === 'awaiting_client' ? 'running' : raw;
  const name = stringOf(messageField(step, 'name')) ?? '';
  const displayTitle = nonBlank(stringOf(messageField(step, 'display_title')));
  const title = displayTitle ?? humanized(name);
  const summary = nonBlank(stringOf(messageField(step, 'summary')));
  const duration = intOf(messageField(step, 'duration_ms'));
  const durationMs =
    duration !== undefined && duration >= 0 ? duration : undefined;
  let approval: AIToolApproval | undefined;
  let authorization: AIToolAuthorization | undefined;
  if (asksPerson(message, step, reading)) {
    approval = approvalOf(
      id,
      objectOf(messageField(step, 'approval')),
      status,
      title,
      summary,
      messageField(step, 'arguments') ?? undefined,
    );
    authorization = authorizationOf(
      id,
      objectOf(messageField(step, 'authorization')),
      status,
      displayTitle,
      summary,
    );
  }
  return Object.freeze({
    id,
    name,
    title,
    status,
    detail: summary === title ? undefined : summary,
    startedAt: reading.began(id, status, durationMs),
    durationMs,
    executor: stringOf(messageField(step, 'executor')) ?? 'server',
    approval,
    authorization,
  });
}

function approvalOf(
  id: string,
  asked: Record<string, unknown> | undefined,
  status: AIToolCallStatus,
  title: string,
  summary: string | undefined,
  args: unknown,
): AIToolApproval | undefined {
  // A question with no title asks nothing.
  const askedTitle = asked && stringOf(asked['title']);
  if (asked && askedTitle) {
    return Object.freeze({
      id,
      title: askedTitle,
      message: stringOf(asked['message']) ?? '',
      reason: nonBlank(stringOf(asked['reason'])),
      allowTitle: stringOf(asked['allow_title']),
      declineTitle: stringOf(asked['decline_title']),
      arguments: args,
      decision: stringOf(asked['decision']),
      isSending: false,
      failed: false,
    });
  }
  if (status !== 'awaiting_approval') {
    return undefined;
  }
  return Object.freeze({
    id,
    title,
    message: summary ?? '',
    reason: undefined,
    allowTitle: undefined,
    declineTitle: undefined,
    arguments: args,
    decision: undefined,
    isSending: false,
    failed: false,
  });
}

/**
 * The step's sign-in. One still asked for has a title and an http(s) page; one the router settled
 * (`expired`, `failed`, `declined`, `connected`) may have lost its page. One that expired or failed
 * can be started again, as the status or, from a router that names none, the step's summary says.
 */
function authorizationOf(
  id: string,
  asked: Record<string, unknown> | undefined,
  status: AIToolCallStatus,
  displayTitle: string | undefined,
  summary: string | undefined,
): AIToolAuthorization | undefined {
  if (!asked) {
    return status === 'awaiting_authorization'
      ? Object.freeze({
          id,
          title: displayTitle ?? 'Connect account',
          providerName: undefined,
          message: summary ?? '',
          url: undefined,
          connectTitle: undefined,
          declineTitle: undefined,
          status: undefined,
          isSending: false,
          failed: false,
          canRetry: false,
        })
      : undefined;
  }
  const providerName =
    stringOf(asked['provider_name']) ?? stringOf(asked['provider']);
  const title =
    stringOf(asked['title']) ??
    (providerName ? `Connect ${providerName}` : undefined);
  const page = webPage(stringOf(asked['url']) ?? stringOf(asked['launch_url']));
  const settled = stringOf(asked['status'])?.toLowerCase();
  if (!title || (!page && !settled)) {
    return undefined;
  }
  const retryable =
    (status === 'cancelled' || status === 'failed') &&
    (settled === 'failed' ||
      settled === 'expired' ||
      (settled === undefined &&
        (summary === 'The sign-in did not go through' ||
          summary === 'The sign-in expired')));
  return Object.freeze({
    id,
    title,
    providerName,
    message: stringOf(asked['message']) ?? '',
    url: page && launchUrlOf(page, stringOf(asked['handoff_token'])),
    connectTitle: stringOf(asked['connect_title']),
    declineTitle: stringOf(asked['decline_title']),
    status: settled,
    isSending: false,
    failed: retryable,
    canRetry: retryable,
  });
}

/** The UI a reply carries in its `ai_ui` field, or undefined for none this SDK reads or one with nothing in it yet. */
function uiOf(field: unknown): UIPart | undefined {
  const ui = objectOf(field);
  const format = ui && stringOf(ui['format']);
  const value = ui?.['content'];
  if (!ui || !format || value === undefined || value === null) {
    return undefined;
  }
  // A field newer than this SDK can lay its UI out differently.
  const version = ui['v'];
  if (typeof version === 'number' && version > SUPPORTED_VERSION) {
    return undefined;
  }
  const content = typeof value === 'string' ? value : JSON.stringify(value);
  if (!nonBlank(content)) {
    return undefined;
  }
  return Object.freeze({
    type: 'ui',
    format,
    content,
    isStreaming: ui['status'] === 'streaming',
    version: nonBlank(stringOf(ui['version'])),
  });
}

/** The sources a reply cites, as the router keeps them in its `support_message`: each once, and only a web page. */
function sourcesOf(field: unknown): SourcePart[] {
  const entries = objectOf(field)?.['sources'];
  if (!Array.isArray(entries)) {
    return [];
  }
  const seen = new Set<string>();
  const sources: SourcePart[] = [];
  entries.forEach((entry: unknown, index) => {
    const fields = objectOf(entry);
    const link = stringOf(fields?.['url'])?.trim();
    if (!fields || !link || !webPage(link)) {
      return;
    }
    const id = nonBlank(stringOf(fields['id'])) ?? `source-${index}`;
    if (seen.has(id)) {
      return;
    }
    seen.add(id);
    sources.push(
      Object.freeze({
        type: 'source',
        id,
        title: nonBlank(stringOf(fields['title'])) ?? link,
        url: link,
        citation: nonBlank(stringOf(fields['citation'])),
      }),
    );
  });
  return sources;
}

/** The keys an attachment's own fields are read from, which `extraData` leaves out. */
const READ_KEYS = new Set([
  'type',
  'image_url',
  'asset_url',
  'thumb_url',
  'title',
  'fallback',
  'file_size',
  'mime_type',
]);

/** A photo, a voice note, a video or a file a message carries, as `MessageAttachment`, or nothing for a step, a link preview or a kind of another sort. */
function attachmentOf(attachment: unknown): MessageAttachment[] {
  if (typeof attachment !== 'object' || attachment === null) {
    return [];
  }
  const type = messageField(attachment, 'type');
  if (typeof type !== 'string' || type.startsWith('ai_')) {
    return [];
  }
  // Stream Chat's preview of a link in the message's text, which it adds on its own as an
  // `image` or a `video` (a page's picture, a YouTube player). It is not something the person
  // sent, and the link is already in the text: read as a photo it showed as an empty tile.
  if (stringOf(messageField(attachment, 'og_scrape_url')) !== undefined) {
    return [];
  }
  const mimeType = stringOf(messageField(attachment, 'mime_type'));
  const asset = stringOf(messageField(attachment, 'asset_url'));
  let kind: MessageAttachment['kind'];
  let url: string | undefined;
  if (type === 'image') {
    kind = 'image';
    url =
      stringOf(messageField(attachment, 'image_url')) ??
      asset ??
      stringOf(messageField(attachment, 'thumb_url'));
  } else if (type === 'audio' || type === 'voiceRecording') {
    kind = 'audio';
    url = asset;
  } else if (type === 'video') {
    kind = 'video';
    url = asset;
  } else if (type === 'file') {
    kind = mimeType?.startsWith('image/')
      ? 'image'
      : mimeType?.startsWith('audio/')
        ? 'audio'
        : mimeType?.startsWith('video/')
          ? 'video'
          : 'file';
    url = asset;
  } else {
    return [];
  }
  const width = positiveOf(messageField(attachment, 'original_width'));
  const height = positiveOf(messageField(attachment, 'original_height'));
  const duration = positiveOf(messageField(attachment, 'duration'));
  const thumbnailUrl =
    kind === 'video'
      ? stringOf(messageField(attachment, 'thumb_url'))
      : undefined;
  const extraData = Object.fromEntries(
    Object.entries(fieldsOf(attachment)).filter(([key]) => !READ_KEYS.has(key)),
  );
  return [
    Object.freeze({
      kind,
      url,
      name:
        stringOf(messageField(attachment, 'title')) ??
        stringOf(messageField(attachment, 'fallback')),
      size: positiveOf(messageField(attachment, 'file_size')),
      mimeType,
      extraData: Object.freeze(extraData),
      // Both or neither: a view sizes it by the two together.
      ...(width !== undefined && height !== undefined ? { width, height } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
    }),
  ];
}

/** A size or a length as a number above 0, from a number or a numeric string. */
function positiveOf(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function branchOf(
  index: number,
  count: number,
  of: MessageBranch['of'],
): MessageBranch {
  return Object.freeze({ index, count, of });
}

/** An attachment's fields, its `custom` ones (stream-chat 10) merged under its own. */
function fieldsOf(attachment: object): Readonly<Record<string, unknown>> {
  const { custom, ...own } = attachment as Record<string, unknown>;
  return Object.freeze({ ...objectOf(custom), ...own });
}
