import { isRecord } from '../internal/guards.js';
import type { Turn, TurnUI } from '../session/conversation.js';
import { a2uiMessages } from '../ui/a2ui/check.js';

/**
 * What the agent put in the chat during a call that waits for the person, such as a choice to
 * make: `voice.state`'s `waitingInChat`.
 */
export type VoiceChatPrompt = {
  /** The latest turn of the agent's with UI to answer. */
  readonly turnId: string;
  /** How many turns with UI wait, for a badge. */
  readonly count: number;
  /** How many options the latest one offers, or undefined where its format doesn't say. */
  readonly options: number | undefined;
};

/**
 * What waits in the chat: the agent's turns with finished UI since the person last spoke or
 * wrote, up to the turn `seenId` that the chat was last opened at. `before` holds the turns from
 * before the call.
 */
export function chatPromptOf(
  turns: readonly Turn[],
  before: ReadonlySet<string>,
  seenId: string | undefined,
): VoiceChatPrompt | undefined {
  let latest: { readonly id: string; readonly ui: TurnUI } | undefined;
  let count = 0;
  for (let index = turns.length - 1; index >= 0; index--) {
    const turn = turns[index]!;
    if (before.has(turn.id) || turn.id === seenId) {
      break;
    }
    if (turn.speaker !== 'agent') {
      // Words still being heard may come to nothing: an answer is one that was heard.
      if (turn.interim) {
        continue;
      }
      break;
    }
    if (turn.ui?.status === 'complete') {
      latest ??= { id: turn.id, ui: turn.ui };
      count++;
    }
  }
  return latest
    ? Object.freeze({ turnId: latest.id, count, options: optionsOf(latest.ui) })
    : undefined;
}

/** Whether both say the same of the chat. */
export function sameChatPrompt(
  a: VoiceChatPrompt | undefined,
  b: VoiceChatPrompt | undefined,
): boolean {
  return (
    a === b ||
    (a?.turnId === b?.turnId &&
      a?.count === b?.count &&
      a?.options === b?.options)
  );
}

const counted = new WeakMap<TurnUI, { readonly options: number | undefined }>();

/** The options UI offers, counted once: a turn is looked at again with every word said after it. */
function optionsOf(ui: TurnUI): number | undefined {
  let known = counted.get(ui);
  if (!known) {
    known = { options: countOptions(ui) };
    counted.set(ui, known);
  }
  return known.options;
}

/** A picker's options, or else its buttons. Several pickers ask several things, which no one number says. */
function countOptions({ content, format }: TurnUI): number | undefined {
  if (format !== 'a2ui') {
    return undefined;
  }
  const components = new Map<unknown, Record<string, unknown>>();
  for (const message of a2uiMessages(content)) {
    for (const component of componentsOf(message)) {
      components.set(component.id, component);
    }
  }
  let picked: number | undefined;
  let buttons = 0;
  for (const { children, component, options } of components.values()) {
    // Repeated over the surface's data, so how many show isn't written here.
    if (isRecord(children)) {
      return undefined;
    }
    if (component === 'ChoicePicker') {
      if (picked !== undefined || !Array.isArray(options)) {
        return undefined;
      }
      picked = options.length;
    } else if (component === 'Button') {
      buttons++;
    }
  }
  return picked || buttons || undefined;
}

function componentsOf(text: string): Record<string, unknown>[] {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return [];
  }
  if (!isRecord(message)) {
    return [];
  }
  const { createSurface, updateComponents } = message;
  const batch = isRecord(updateComponents) ? updateComponents : createSurface;
  return isRecord(batch) && Array.isArray(batch.components)
    ? batch.components.filter(isRecord)
    : [];
}
