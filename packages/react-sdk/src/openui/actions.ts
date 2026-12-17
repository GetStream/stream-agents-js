import {
  type ActionEvent,
  BuiltinActionType,
  type ParseResult,
} from '@openuidev/react-lang';
import {
  aiUIWords,
  isRecord,
  withoutSecretValues,
} from '@stream-io/stream-agents/react';
import type { OpenUIEngine } from './OpenUIRenderer.js';
import {
  type OpenUISecrets,
  secretValuesIn,
  withoutSecrets,
} from './secrets.js';

// The words on the control the person last pressed in a reply's UI, which their message says.
export type Pressed = { at: number; words: string };

const PRESSABLE =
  'button:not([role="tab"]):not([role="option"]), [role="button"]';

/** Whether a click on the reply's UI was on a control, such as a button, with words or without. */
export const isControl = (target: EventTarget | null) =>
  !!(target as Element | null)?.closest?.(PRESSABLE);

/** What the person pressed, from a click on the reply's UI, or nothing for what isn't a control. */
export const pressedOf = (target: EventTarget | null): Pressed | undefined => {
  const control = (target as Element | null)?.closest?.(PRESSABLE);
  const words = control?.textContent?.replace(/\s+/g, ' ').trim();
  return words ? { at: Date.now(), words } : undefined;
};

// How long after a press an action still takes its words: one that waits for a Mutation first
// can take a while.
const PRESS_LASTS_MS = 30_000;

/**
 * What the person did, as the action that tells the agent, in StreamChatOpenUI's shape: a
 * button or follow-up continues the conversation with the words of the control they pressed as
 * the label, as they saw them, and carries the step's message for the agent, its `context`, any
 * other params, and the values of the form it belongs to, never what they typed in a secret
 * field. A link opens the way the host allows instead, and an action the library defines but
 * OpenUI doesn't is left out and reported, as the agent has nothing to do with it.
 */
export const actOn = (
  engine: OpenUIEngine,
  messageId: string,
  event: ActionEvent,
  {
    pressed,
    secrets,
    state,
  }: {
    pressed?: Pressed | undefined;
    secrets?: OpenUISecrets | undefined;
    /**
     * The program's whole state, as OpenUI last gave it. A form's own values leave out the
     * `$variables` its fields are bound to, such as a password's, which can still be in the
     * action's context or message.
     */
    state?: Record<string, unknown> | undefined;
  } = {},
) => {
  if (event.type === BuiltinActionType.OpenUrl) {
    const { url } = event.params;
    if (typeof url === 'string') engine.host.open(url);
    return;
  }
  if (event.type !== BuiltinActionType.ContinueConversation) {
    engine.report(
      {
        code: 'unknown-action',
        message: `The action ${event.type} isn't one the agent can take, so it isn't sent`,
      },
      messageId,
    );
    return;
  }
  const hidden = secrets ?? {
    fields: new Set<string>(),
    variables: new Set<string>(),
  };
  const typed = secretValuesIn({ ...state, ...event.formState }, hidden);
  const { context, ...params } = withoutSecretValues(event.params, typed);
  const values =
    event.formName && event.formState
      ? withoutSecrets(event.formState, hidden)
      : {};
  // The agent's own words for what the person did, which may not be what they saw.
  const message = withoutSecretValues(
    event.humanFriendlyMessage ?? '',
    typed,
  ).trim();
  // The control's words can show what was typed in a password field, as the message can.
  const label = withoutSecretValues(
    pressed && Date.now() - pressed.at < PRESS_LASTS_MS
      ? pressed.words
      : aiUIWords(event.formName || event.type),
    typed,
  );
  void engine.host.send({
    format: 'openui',
    label,
    messageId,
    name: event.type,
    payload: {
      ...(context === undefined ? {} : { context }),
      ...(message && message !== label ? { message } : {}),
      ...(Object.keys(params).length ? { params } : {}),
      ...(event.formName ? { form: event.formName } : {}),
      ...(Object.keys(values).length ? { values } : {}),
    },
  });
};

// How often a Query may ask one of the app's tools for the same thing: an agent's program can
// ask for a refresh every fraction of a second.
const QUERY_REFRESH_MS = 5_000;

type Asked = { at: number; output: Promise<unknown> };

/**
 * How long after the person presses a control in a reply's UI the tools it runs count as theirs:
 * as long as a browser's activation lasts, so a Mutation the press runs after another still can.
 */
export const TOOL_PRESS_MS = 5_000;

/**
 * The tools a program's Mutation() statements name and no Query() does: the only ones a press
 * can run as the person's. OpenUI asks for a Query's tool and a Mutation's alike, by name, so a
 * tool a Query names, which runs on its own whenever it refreshes, never counts as the person's,
 * nor does one named by anything but a plain string.
 */
export const mutationToolsOf = (
  parsed: ParseResult | null,
): ReadonlySet<string> => {
  // A statement's tool, or undefined for one not named by a plain string, which could be any.
  const toolOf = ({ toolAST }: { toolAST: unknown }) =>
    isRecord(toolAST) && toolAST.k === 'Str' && typeof toolAST.v === 'string'
      ? toolAST.v
      : undefined;
  const queried = (parsed?.queryStatements ?? []).map(toolOf);
  if (queried.includes(undefined)) return new Set();
  return new Set(
    (parsed?.mutationStatements ?? [])
      .map(toolOf)
      .filter(
        (name): name is string => name !== undefined && !queried.includes(name),
      ),
  );
};

/**
 * The host's tools as a program's Query() and Mutation() run them: one that changes something
 * runs only while `isActing` says its call is the person's, just after they pressed a control in
 * this reply's UI that runs it, and the same question asked again within a few seconds, as a
 * Query refreshing on its own does, gets the answer it got. A press elsewhere on the page, such
 * as sending a message, doesn't count, as the browser's own activation would.
 */
export const hostToolProvider = (
  engine: OpenUIEngine,
  isActing: (name: string) => boolean = () => false,
) => {
  const asked = new Map<string, Asked>();
  return Object.fromEntries(
    engine.host.toolNames.map((name) => [
      name,
      (args: Record<string, unknown>) => {
        const userInitiated = isActing(name);
        if (userInitiated)
          return engine.host.runTool(name, args, { userInitiated });
        let key: string;
        try {
          key = `${name}\u0000${JSON.stringify(args)}`;
        } catch {
          return engine.host.runTool(name, args);
        }
        const last = asked.get(key);
        if (last && Date.now() - last.at < QUERY_REFRESH_MS) return last.output;
        const output = engine.host.runTool(name, args);
        asked.set(key, { at: Date.now(), output });
        return output;
      },
    ]),
  );
};
