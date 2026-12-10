import type { ChartSpec, Datum } from '../types';
import { colorFromLabel } from '../utils/generate-pie-colors';
import { pieSliceOf, pieTitleOf } from './pieSlice';

export const parseMermaidPie = (lines: string[]): ChartSpec => {
  let title: string | undefined;
  const data: Datum[] = [];
  const usedHues: number[] = [];
  for (const ln of lines.slice(1)) {
    const lineTitle = pieTitleOf(ln);
    // TODO: Check if this is correct ? We only have one group.
    if (lineTitle !== undefined) {
      title = lineTitle;
      continue;
    }
    const slice = pieSliceOf(ln);
    if (slice) {
      const label = slice.label.trim();
      data.push({
        dimension: label,
        value: Number(slice.value),
        color: colorFromLabel(label, usedHues),
      });
    }
  }
  return { type: 'pie', title, data };
};

export const parseMermaid = (code: string) => {
  const lines = code.split(/\r?\n/).map((l) => l.trim());
  if (/^pie\b/i.test(lines[0] || '')) return parseMermaidPie(lines);

  throw new Error('Unknown mermaid diagram type');
};
