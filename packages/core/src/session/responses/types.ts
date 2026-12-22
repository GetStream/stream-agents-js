import type { RewoundTo } from '../../chat/branches/rewinds.js';
import type { Schemas } from '../../client/client.js';
import type { LiveResponse } from '../live-response.js';
import type { AgentResponse } from './agent-response.js';

export type WatchResponse = (requestId: string) => LiveResponse | undefined;

/** An image handed to the model alongside the question. */
export type ImageSource = Schemas['ImageSource'];

/** A voice note for the model: a web URL or a data URI of the recording. */
export type AudioSource = Schemas['AudioSource'];

/**
 * A file for the agent to read, a PDF or a Word document: a public web URL (up to 20 MiB) or a
 * base64 data URI (up to 8 MiB), and its `name`, which its message shows.
 */
export type FileSource = Schemas['FileSource'];

export interface CreateResponseOptions {
  images?: ImageSource[];
  /**
   * A voice note to answer, such as a data URI of a recording. The router transcribes it and
   * answers what was said, after the text when both are sent, so the text may then be empty.
   */
  audio?: AudioSource;
  /**
   * A file for the agent to read, a PDF or a Word document, now and in every later turn. The
   * router takes one per question, and none beside `audio`.
   */
  files?: FileSource[];
  /** Caps this answer, reasoning included, and the replies that finish it after its tools. */
  maxOutputTokens?: number;
  /** How long the model may think first: one of the efforts the session's model accepts. */
  reasoningEffort?: string;
  /**
   * What the person did in the UI an earlier reply showed, which the text says in their words:
   * the reply (`message_id`), the UI's format and the action (`name`), with what it carries
   * (`payload`), such as an `AIUIAction`'s JSON. Their message carries it as
   * `custom.ai_ui_action`, and the model is told it after the text. An empty one is not sent.
   */
  uiAction?: UIAction;
  /**
   * The id the router answers this question once under. Left out, a fresh one is made. Pass
   * the same one to ask again after a failure that may have reached the router, such as one
   * with status 0, so the agent does not answer the same question twice.
   */
  requestId?: string;
}

/** What the person did in a reply's generated UI, as the router takes it. */
export type UIAction = NonNullable<
  Schemas['CreateResponseRequest']['ui_action']
>;

/**
 * What may go with a regenerate or an edit. Images, files and a UI action may not: the router
 * refuses them beside `replaces`, since the question asked again is text alone.
 */
export type BranchResponseOptions = Pick<
  CreateResponseOptions,
  'maxOutputTokens' | 'reasoningEffort' | 'requestId'
>;

/** A response named by its handle, its record, one of its items, or its id. */
export type ResponseRef =
  | AgentResponse
  | Schemas['AgentResponse']
  | Schemas['AgentResponseItem']
  | string;

/**
 * Called before a regenerate, an edit or an activation is sent, and answering what to do with
 * the `rewound_to` it comes back with: the session drops the hidden messages from its channel.
 */
export type Branching = () => (rewoundTo: RewoundTo | undefined) => void;
