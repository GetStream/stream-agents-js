import type { Schemas } from '../client/client.js';

/**
 * What a function says and shows: words, and pictures the model looks at with them.
 *
 * Return one from `run` when the answer is something to see, such as a photo the device
 * took. Anything else a function returns is words only.
 */
export class ToolOutput {
  /** What the function says. */
  readonly text: string;
  /** What the function shows: an image URL, or a data URI. */
  readonly images: readonly Schemas['ImageSource'][];

  constructor(
    output: { text?: string; images?: readonly Schemas['ImageSource'][] } = {},
  ) {
    this.text = output.text ?? '';
    this.images = output.images ?? [];
  }
}

/** One part of a result that shows pictures, as the router takes it. */
export type ToolOutputPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: string } };

/**
 * Turns what a function returned into what the model is told.
 *
 * A string is already that; a `ToolOutput` with images is its words and then its pictures, as
 * parts; everything else becomes JSON.
 */
export function render(output: unknown): string | ToolOutputPart[] {
  if (output instanceof ToolOutput) {
    if (output.images.length === 0) {
      return output.text;
    }
    return [
      ...(output.text ? [{ type: 'text' as const, text: output.text }] : []),
      ...output.images.map((image) => ({
        type: 'image_url' as const,
        image_url: {
          url: image.url,
          ...(image.detail ? { detail: image.detail } : {}),
        },
      })),
    ];
  }
  if (typeof output === 'string') {
    return output;
  }
  if (output === undefined) {
    return '';
  }
  try {
    return JSON.stringify(output) ?? String(output);
  } catch {
    return String(output);
  }
}

/** What an error says of itself: its message, or the thing thrown as text. */
export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
