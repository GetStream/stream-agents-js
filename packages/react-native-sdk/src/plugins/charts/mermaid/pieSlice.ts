// A pie chart's lines, read by scanning: the regular expressions this replaces,
// /^title\s+(.+)$/i and /^(?:"([^"]+)"|([^"]+))\s*:\s*([+-]?\d+(?:\.\d+)?)/, take time quadratic in
// a long run of spaces. The lines come trimmed.

const LINE_END = /[\n\r\u2028\u2029]/;
const VALUE = /\s*([+-]?\d+(?:\.\d+)?)/y;

/** The title a `title …` line names, or undefined for any other line. */
export function pieTitleOf(line: string): string | undefined {
  const keyword = /^title\s+/i.exec(line);
  if (!keyword) return undefined;
  const title = line.slice(keyword[0].length);
  return title && !LINE_END.test(title) ? title.trim() : undefined;
}

/** The number after the colon at `colon`, as written. */
function valueAfter(line: string, colon: number): string | undefined {
  VALUE.lastIndex = colon + 1;
  return VALUE.exec(line)?.[1];
}

/** A `label: value` line's label (untrimmed) and value, as written. */
export function pieSliceOf(
  line: string,
): { label: string; value: string } | undefined {
  if (line.startsWith('"')) {
    const close = line.indexOf('"', 1);
    if (close <= 1) return undefined;
    let colon = close + 1;
    while (colon < line.length && /\s/.test(line[colon]!)) colon++;
    if (line[colon] !== ':') return undefined;
    const value = valueAfter(line, colon);
    return value === undefined
      ? undefined
      : { label: line.slice(1, close), value };
  }
  // The label runs to the last colon before any quote that a number follows.
  const quote = line.indexOf('"');
  const head = quote === -1 ? line : line.slice(0, quote);
  for (
    let colon = head.lastIndexOf(':');
    colon > 0;
    colon = head.lastIndexOf(':', colon - 1)
  ) {
    const value = valueAfter(line, colon);
    if (value !== undefined) return { label: head.slice(0, colon), value };
  }
  return undefined;
}
