import type { ToolCallContext } from './context.js';

/** A JSON Schema object describing what a tool takes. */
export type ParameterSchema = Readonly<Record<string, unknown>>;

/** One problem a {@link StandardToolSchema} found with a value. */
export interface StandardIssue {
  readonly message: string;
  readonly path?:
    ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardIssue> };

/**
 * A schema that validates a value and says what it takes as JSON Schema, in the shape of
 * Standard Schema and Standard JSON Schema (https://standardschema.dev). A Zod 4 schema is
 * one, as are ArkType's and Valibot's.
 */
export interface StandardToolSchema<Input = unknown, Output = Input> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly jsonSchema: {
      readonly input: (options: {
        readonly target: 'draft-2020-12';
      }) => Record<string, unknown>;
    };
    readonly types?:
      { readonly input: Input; readonly output: Output } | undefined;
  };
}

/** One of the caller's own functions, as the model is offered it and as it runs. */
export interface Tool<In = Readonly<Record<string, unknown>>> {
  /** How the model asks for it. */
  name: string;
  /** What the model is told it does, which is the whole of how it decides to reach for one. */
  description: string;
  /**
   * What the arguments are: a JSON Schema object, or a schema such as a Zod 4 `z.object`.
   *
   * A JSON Schema is told to the model as it is, and `run` is handed the arguments
   * unchecked. A Zod schema is told to the model as the JSON Schema it describes, and each
   * call's arguments are parsed by it first: `run` is handed what it parsed, typed from it,
   * and arguments it refuses fail the call with what was wrong, for the model to correct.
   * A rule JSON Schema cannot say, such as a `refine`, still holds; the model is just not
   * told it.
   */
  parameters?: ParameterSchema | StandardToolSchema<unknown, In>;
  /**
   * Who runs it, as the conversation shows it: `server`, what the router assumes, or
   * `client`, a person's device, whose call is shown with its arguments to every channel
   * member. Either way this process answers it.
   */
  executor?: 'server' | 'client';
  /**
   * What a call is doing, in words for the people in the conversation, such as "Checking
   * your location". At most 80 characters, shown on the reply's tool call attachment.
   */
  displayTitle?: string;
  /**
   * What a person is asked before each call runs. A call that asks waits in the `approvals`
   * of `session.state` until `session.decide` answers it. On a voice call the agent asks the
   * caller out loud instead, with each `{name}` in the title filled in from the call's
   * arguments, and runs the call on a yes within 15 seconds (`toolCallContext.approved`). A
   * tool hosted through dispatch is asked about only on a voice call.
   */
  approval?: ToolApproval;
  /**
   * Whether the caller talking over the agent cancels a call in flight. Off, the default,
   * the call keeps running and the model is told it is still going.
   */
  interruptible?: boolean;
  /**
   * How long one call may take, in milliseconds, in place of the session's. A call that takes
   * longer is aborted and fails. Zero or omitted takes the session's.
   */
  timeoutMs?: number;
  /**
   * How many calls to it run at once. A call over the cap waits its turn, and its timeout keeps
   * counting while it waits. Omitted, its calls are capped only by how many its `Tools` runs at
   * once in all, 16 unless `setConcurrency` says otherwise.
   */
  concurrency?: number;
  /**
   * Runs it, with the arguments and then the call it runs for, which a function that needs
   * neither who asked nor how to tell them how it is going leaves out. What it returns is
   * rendered for the model: a string is used as it is, a `ToolOutput` also shows the model its
   * images, and anything else becomes JSON.
   */
  run: (input: In, toolCallContext: ToolCallContext) => unknown;
}

/** The person whose turn asked for a call. */
export interface ToolUser {
  id: string;
  name: string;
  custom: Readonly<Record<string, unknown>>;
}

/** The Chat channel a call was made in, and the session's own labels. */
export interface ToolConversation {
  cid: string;
  custom: Readonly<Record<string, unknown>>;
}

/** What the router said about a call. */
export interface ToolCallFields {
  /**
   * The id the model gave the call. A call the router sends again keeps it, but it is the
   * model's, so it is only unique within a session, and a turn the model writes again calls
   * with new ids: make a side effect happen once with `sessionId` and `id` together.
   */
  id: string;
  sessionId: string;
  turnId: string;
  /** The person whose turn asked for it. Empty when the router did not say. */
  user: ToolUser;
  conversation: ToolConversation;
  /** The caller already said yes to this call out loud, on a voice call. */
  approved: boolean;
}

/**
 * How a running call reaches the session it runs for. The socket that delivered the call
 * provides one; a test of a function's progress can too.
 */
export interface ToolLine {
  /** Asks for the call to keep going when the caller talks over the agent; resolves with whether it was still running to be held. */
  hold(id: string, signal?: AbortSignal): Promise<boolean>;
  /** Tells the session how the call is going. */
  update(id: string, update: ToolCallUpdate): void;
}

/** What a running call tells the people in the conversation. */
export interface ToolCallUpdate {
  /**
   * Replaces the call's display title while it runs, such as "Comparing 40 flights", and on a
   * voice call the agent tells the caller about it in its own words. Left out, the title stays.
   */
  title?: string;
  /**
   * Replaces the call's data whole, for their app to show, such as a card under the message.
   * It is kept once the call finishes. Left out, the data stays.
   */
  custom?: Record<string, unknown>;
}

/**
 * A tool's question to the person whose message a call answers.
 *
 * In a conversation kept in Stream Chat the call's step carries it as `awaiting_approval`,
 * and every channel member can read it: keep anything private out of it. A client tool is
 * asked about only once the router knows the install to address it to; until then, declare
 * it with the server executor.
 */
export interface ToolApproval {
  /** The question, such as "Share your location?". At most 80 characters. */
  title: string;
  /** What allowing it shares or does, such as "Only your city is shared." */
  message?: string;
  /**
   * The string argument in which the model says why it wants the call, shown beside the
   * question. Declare it in `parameters` so the model fills it in.
   */
  reasonArgument?: string;
  /** The label of the button that allows the call. */
  allowTitle?: string;
  /** The label of the button that declines it. */
  declineTitle?: string;
}

/** How a `Tools` treats its functions' calls. */
export interface ToolsOptions {
  /**
   * What the model is told when one of these functions throws, in place of the error's message.
   *
   * Left out, the message goes to the model as it is, which is how it can say something useful
   * about a tool that did not work, and is why a function may throw words meant for it. The model
   * may repeat it to the person, and the conversation keeps it, and an error from a library a
   * function calls can name an internal host, a table or a value from a record. The safe hook
   * passes on only an error of the app's own, thrown with words meant for the model, and says
   * something plain for anything else. Either way it is cut to 1,024 characters.
   *
   * ```ts
   * class ToolError extends Error {}
   * new Tools({ onError: (error, call) => (error instanceof ToolError ? error.message : `${call.name} failed`) });
   * ```
   */
  onError?: (
    error: unknown,
    call: { readonly name: string; readonly id: string },
  ) => string;
}
