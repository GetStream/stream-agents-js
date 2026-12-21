import { formatMinutesAndSeconds } from '../internal/format.js';
import type { CoreTFunction } from '../i18n/types.js';

/** Splits reasoning at blank lines. It only grows at its end, so a paragraph's position is a stable identity. */
export function splitReasoningParagraphs(text: string): string[] {
  return text
    .split('\n\n')
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

/** A paragraph of reasoning with its headings as bold lines, since a paragraph of thinking has no document to structure. */
export function headingsAsBold(paragraph: string): string {
  return paragraph
    .split('\n')
    .map((line) => {
      const hashes = /^ *#+/.exec(line);
      if (!hashes) return line;
      const title = line.slice(hashes[0].length).replace(/^\s+/, '');
      // A heading ends at the end of its line.
      if (/[\r\u2028\u2029]/.test(title)) return line;
      const heading = title.trim();
      return heading ? `**${heading}**` : line;
    })
    .join('\n');
}

/** Whether reasoning is open before its reader chooses: while the model thinks, as live reasoning shows; once done, as it starts. */
export function opensByDefault(
  isThinking: boolean,
  showsLiveReasoning: boolean,
  initiallyExpanded: boolean,
): boolean {
  return isThinking ? showsLiveReasoning : initiallyExpanded;
}

/**
 * A reasoning header: "Thinking…" for its first second, then the seconds it has thought
 * ("Thinking… 7s"); once done, how long it thought ("Thought for 12s", never under a second), or
 * "Thought process" when that is not known.
 *
 * @param elapsed The seconds the model has been thinking, while it is.
 * @param thought The seconds it thought, once done, if known.
 * @param locale The language the seconds' units are written in: English by default.
 */
export function reasoningTitle(
  t: CoreTFunction,
  {
    elapsed,
    isThinking,
    locale,
    thought,
  }: {
    isThinking: boolean;
    elapsed: number;
    thought: number | undefined;
    locale?: string | undefined;
  },
): string {
  if (isThinking) {
    return elapsed >= 1
      ? t('reasoning.thinkingFor.label', 'Thinking… {{ duration }}', {
          duration: formatMinutesAndSeconds(elapsed, locale),
        })
      : t('reasoning.thinking.label', 'Thinking…');
  }
  return thought === undefined
    ? t('reasoning.thoughtProcess.label', 'Thought process')
    : t('reasoning.thoughtFor.label', 'Thought for {{ duration }}', {
        duration: formatMinutesAndSeconds(Math.max(1, thought), locale),
      });
}
