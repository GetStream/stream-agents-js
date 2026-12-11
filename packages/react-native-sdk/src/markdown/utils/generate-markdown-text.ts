import { find } from 'linkifyjs';

import type { LinkInfo } from '../types';

/** `text`, cut to `length` characters with `...` at the end when it is longer. */
const truncate = (text: string, length: number) => {
  const characters = Array.from(text);
  return characters.length <= length
    ? text
    : `${characters.slice(0, length - 3).join('')}...`;
};

export function escapeRegExp(text: string) {
  return text.replace(/[-[\]{}()*+?.,/\\^$|#]/g, '\\$&');
}

/**
 * A markdown link or image, such as `[Google](https://www.google.com "Search")`: a label that may
 * hold one level of brackets, then a URL in angle brackets or one that may hold one level of
 * parentheses, then an optional title. No part crosses a line, and every repeated part starts
 * with a character the others can't, so the match is linear in a line: a greedy `.*` on both
 * label and URL took seconds on a few kilobytes of `[](`.
 */
const MARKDOWN_LINK_RE =
  /\[(?:[^[\]\n]|\[[^[\]\n]*\])*\]\((?:<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\)))?\s*\)/g;

/** Removes markdown links such as `[Google](https://www.google.com)` from `input`. */
const removeMarkdownLinksFromText = (input: string) =>
  input.replace(MARKDOWN_LINK_RE, '');

/** Removes `@name@domain.tld` mentions so a username with an email is not parsed as a link. */
const removeUserNamesWithEmailFromText = (input: string) =>
  input.replace(/@(\w+(\.\w+)?)(@\w+\.\w+)/g, '');

export const parseLinksFromText = (input?: string): LinkInfo[] => {
  if (!input) {
    return [];
  }
  const strippedInput = [
    removeMarkdownLinksFromText,
    removeUserNamesWithEmailFromText,
  ].reduce((acc, fn) => fn(acc), input);

  const links = find(strippedInput, 'url');
  const emails = find(strippedInput, 'email');

  const result: LinkInfo[] = [...links, ...emails].map(({ href, value }) => {
    let hrefWithProtocol = href;
    // Hrefs without a built-in scheme get `http://`:
    // https://reactnative.dev/docs/0.73/linking?syntax=ios#built-in-url-schemes
    const pattern = new RegExp(/^(mailto:|tel:|sms:|\S+:\/\/)/);
    if (!pattern.test(hrefWithProtocol)) {
      hrefWithProtocol = 'http://' + hrefWithProtocol;
    }

    return {
      raw: value,
      url: hrefWithProtocol,
    };
  });

  return result;
};

const FENCE_OPEN_RE = / {0,3}(`{3,}|~{3,})/y;
// What ends inline code: the backtick run closing it, or the end of its paragraph (a blank line
// or a line opening a fence).
const INLINE_CODE_STOP_RE = /`+|\n[ \t]*\n|\n {0,3}(?:`{3}|~{3})/g;

/** Where the fence opened at `start` ends: after its closing line, or at the end of `text`. */
const fenceEnd = (text: string, start: number, fence: string) => {
  const lineEnd = text.indexOf('\n', start);
  if (lineEnd < 0) return text.length;
  const close = new RegExp(
    `\\n {0,3}${fence[0]}{${fence.length},}[ \\t]*(?=\\n|$)`,
    'g',
  );
  close.lastIndex = lineEnd;
  return close.exec(text) ? close.lastIndex : text.length;
};

/** Where the inline code opened by `run` backticks at `start` ends, or -1 when nothing closes it. */
const inlineCodeEnd = (text: string, start: number, run: number) => {
  INLINE_CODE_STOP_RE.lastIndex = start + run;
  for (let match; (match = INLINE_CODE_STOP_RE.exec(text));) {
    if (match[0][0] !== '`') return -1;
    if (match[0].length === run) return INLINE_CODE_STOP_RE.lastIndex;
  }
  return -1;
};

/**
 * `text` cut into what is code and what isn't, with the code at odd indexes: fences opened at the
 * start of a line, closed or still streaming in, and inline code between backtick runs of the same
 * length within a paragraph. Links are not made in code.
 */
const splitCode = (text: string) => {
  const parts: string[] = [];
  let plain = 0;
  let index = 0;
  while (index < text.length) {
    FENCE_OPEN_RE.lastIndex = index;
    const fence =
      index === 0 || text[index - 1] === '\n' ? FENCE_OPEN_RE.exec(text) : null;
    let end = -1;
    if (fence?.[1]) {
      end = fenceEnd(text, index, fence[1]);
    } else if (text[index] === '`') {
      let run = 1;
      while (text[index + run] === '`') run++;
      end = inlineCodeEnd(text, index, run);
      if (end < 0) {
        index += run;
        continue;
      }
    } else {
      index++;
      continue;
    }
    parts.push(text.slice(plain, index), text.slice(index, end));
    plain = index = end;
  }
  parts.push(text.slice(plain));
  return parts;
};

export const generateMarkdownText = (text?: string) => {
  if (!text) {
    return null;
  }

  let resultText = text;

  const linkInfos = parseLinksFromText(resultText);
  if (linkInfos.length > 0) {
    // Every link wrapped in markdown link syntax in one pass over the text, so a link is wrapped
    // once however often it repeats, a link that starts another is not wrapped inside it (the
    // longest is tried first), and a `$` in a URL stays a `$`. Replacing each link in turn over
    // the whole text wrapped the links already wrapped again, doubling the text for every
    // repeat, until a reply listing one URL 20 times threw while it rendered.
    const urlOf = new Map<string, string>();
    for (const { raw, url } of linkInfos) {
      if (!urlOf.has(raw)) urlOf.set(raw, url);
    }
    const raws = [...urlOf.keys()].sort((a, b) => b.length - a.length);
    const linkRegEx = new RegExp(raws.map(escapeRegExp).join('|'), 'g');
    resultText = splitCode(resultText)
      .map((part, index) =>
        // Odd parts are code, shown and copied as the model wrote it.
        index % 2 === 1
          ? part
          : part.replace(
              linkRegEx,
              (raw: string, offset: number, full: string) =>
                // A link right after `@` stays plain text, so a mention such as
                // `@test.user@gmail.com` isn't a link.
                full[offset - 1] === '@'
                  ? raw
                  : `[${truncate(raw, 200)}](${urlOf.get(raw) ?? raw})`,
            ),
      )
      .join('');
  }

  // Collapses indentation after a newline, except in code and before a list item (a `-`, `*`, `+`
  // or `1.` marker followed by a space, at any nesting depth, optionally quoted with `>`).
  const LIST_START_RE =
    /^[ \t]*(?:> ?)*?(?:[*+-]|\d+\.)(?: |\t)(?:\[(?: |x|X)\] )?/;

  resultText = resultText.replace(
    // 1) fenced code blocks (``` <some code here> ```)
    // 2) inline code (`…`)
    // 3) newline followed by 2 or more spaces/tabs
    /(```[\s\S]*?```|`[^`]*?`)|\n([ \t]{2,})/g,
    (match, code, spaces, offset, full) => {
      // Code spans and fences are returned untouched.
      if (code) return code;

      const after = full.slice(offset + match.length);

      return LIST_START_RE.test(after) ? `\n${spaces}` : '\n';
    },
  );

  // A blank line before each fence makes the parser treat it as a separate block, which code blocks
  // inside list items need. The renderer cleans up the closing state of the code block.
  resultText = resultText.replace(/\n```/g, '\n\n```\n');

  const codeBlockCounts = (resultText.match(/```/g) || []).length;
  if (codeBlockCounts % 2 > 0) {
    resultText += '```';
  }

  return resultText;
};
