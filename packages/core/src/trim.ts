// Trimming by scanning, where a regular expression such as /\/+$/ takes time quadratic in a long
// run of the character that is not at the end.

/** `text` without the run of `chars` (single characters) it starts with. */
export function trimStart(text: string, chars: string): string {
  let start = 0;
  while (start < text.length && chars.includes(text[start]!)) start++;
  return text.slice(start);
}

/** `text` without the run of `chars` (single characters) it ends with. */
export function trimEnd(text: string, chars: string): string {
  let end = text.length;
  while (end > 0 && chars.includes(text[end - 1]!)) end--;
  return text.slice(0, end);
}
