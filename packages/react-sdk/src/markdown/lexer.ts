import { Marked, type Token, type Tokens } from 'marked';

// The lexer only: Markdown is read into tokens and each token drawn as a React element, so what
// the agent wrote is text and attributes React escapes, never HTML. `marked`'s own HTML output,
// which it does not sanitize, is never made.
export const markdown = new Marked({ gfm: true, breaks: false });

// GitHub's footnotes, which `marked` doesn't read: `[^label]` in the text, and its note as
// `[^label]: text` on a line of its own, anywhere a paragraph may start, quoted or in a list too.
// The note runs on over the lines that follow it, as a paragraph would, and over the indented
// ones after a blank line.
export type FootnoteToken = {
  readonly type: 'footnote';
  readonly raw: string;
  readonly label: string;
  readonly tokens: Token[];
};

export type FootnoteRefToken = {
  readonly type: 'footnoteRef';
  readonly raw: string;
  readonly label: string;
  // Set once the whole reply is read, for a reference to a note that shows.
  number?: number;
  id?: string;
  noteId?: string;
};

const FOOTNOTE_START = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/;

const FOOTNOTE_REF = /^\[\^([^\]\s]+)\]/;

// What ends a paragraph, and so a note, without a blank line before it.
const INTERRUPTS =
  /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:[-*_][ \t]*){3,}$|`{3,}|~{3,}|>|[-*+][ \t]|\d{1,9}[.)][ \t]|\[\^[^\]\s]+\]:|\|)/;

const BLANK = /^[ \t]*$/;

const FENCE = /^ {0,3}(?:`{3,}|~{3,})/;

// A line that is a block of its own, which no line runs on from: a heading or a rule.
const BLOCK_LINE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:[-*_][ \t]*){3,}$)/;

const INDENTED = /^(?: {4}|\t)/;

const footnoteLabel = (label: string) => label.toLowerCase();

// The notes a reply has, wherever they are written, by label: the first of a label wins.
export const notesIn = (tokens: readonly Token[]) => {
  const notes = new Map<string, FootnoteToken>();
  markdown.walkTokens(tokens as Token[], (token) => {
    if (token.type === 'footnote') {
      const note = token as unknown as FootnoteToken;
      const label = footnoteLabel(note.label);
      if (!notes.has(label)) {
        notes.set(label, note);
      }
    }
  });
  return notes;
};

// The labels of the notes a reply has, read once its blocks are: a `[^label]` with no note is
// left to the other rules, so `[^tag](/docs)` stays a link.
const labelsByLexer = new WeakMap<object, ReadonlySet<string>>();

markdown.use({
  extensions: [
    {
      name: 'footnote',
      level: 'block',
      childTokens: ['tokens'],
      start: (src: string) => /^ {0,3}\[\^[^\]\s]+\]:/m.exec(src)?.index,
      tokenizer(src: string): FootnoteToken | undefined {
        const first = FOOTNOTE_START.exec(src);
        if (!first) {
          return undefined;
        }
        const lines = src.split('\n');
        const body = [(lines[0] ?? '').slice(first[0].length)];
        // Whether the note's last line leaves a paragraph open, which an unindented line goes on.
        let fenced = false;
        let open = !BLANK.test(body[0] ?? '');
        let last = 0;
        let blanks = 0;
        for (let index = 1; index < lines.length; index++) {
          const line = lines[index] ?? '';
          if (BLANK.test(line)) {
            blanks++;
          } else if (INDENTED.test(line)) {
            const dedented = line.replace(INDENTED, '');
            body.push(...Array<string>(blanks).fill(''), dedented);
            if (FENCE.test(dedented)) {
              fenced = !fenced;
              open = false;
            } else {
              open = !fenced && !BLOCK_LINE.test(dedented);
            }
            blanks = 0;
            last = index;
          } else if (blanks === 0 && open && !INTERRUPTS.test(line)) {
            body.push(line);
            last = index;
          } else {
            break;
          }
        }
        const raw = lines.slice(0, last + 1).join('\n');
        return {
          type: 'footnote',
          raw: last + 1 < lines.length ? `${raw}\n` : raw,
          label: first[1] ?? '',
          tokens: this.lexer.blockTokens(body.join('\n'), []),
        };
      },
    },
    {
      name: 'footnoteRef',
      level: 'inline',
      start: (src: string) => {
        const index = src.indexOf('[^');
        return index === -1 ? undefined : index;
      },
      tokenizer(src: string): FootnoteRefToken | undefined {
        const match = FOOTNOTE_REF.exec(src);
        if (!match) {
          return undefined;
        }
        let labels = labelsByLexer.get(this.lexer);
        if (!labels) {
          labels = new Set(notesIn(this.lexer.tokens).keys());
          labelsByLexer.set(this.lexer, labels);
        }
        const label = match[1] ?? '';
        return labels.has(footnoteLabel(label))
          ? { type: 'footnoteRef', raw: match[0], label }
          : undefined;
      },
    },
  ],
});

export type Footnote = {
  readonly number: number;
  readonly id: string;
  readonly note: FootnoteToken;
  readonly refIds: string[];
};

// What a token holds, for walking a reply's tokens without going into its notes.
const childTokensOf = (token: Token): readonly Token[] => {
  if (token.type === 'list') {
    return (token as Tokens.List).items;
  }
  if (token.type === 'table') {
    const table = token as Tokens.Table;
    return [...table.header, ...table.rows.flat()].flatMap(
      (cell) => cell.tokens,
    );
  }
  return 'tokens' in token && Array.isArray(token.tokens) ? token.tokens : [];
};

// The references in `tokens`, in reading order, leaving out those inside notes.
const refsIn = (tokens: readonly Token[], refs: FootnoteRefToken[] = []) => {
  for (const token of tokens) {
    if (token.type === 'footnoteRef') {
      refs.push(token as unknown as FootnoteRefToken);
    } else if (token.type !== 'footnote' && token.type !== 'image') {
      // An image's description is words only: a reference in it shows nowhere.
      refsIn(childTokensOf(token), refs);
    }
  }
  return refs;
};

// GitHub numbers the notes in the order they are first referred to, and shows only those the
// reply refers to, or a note that shows does: a note nobody refers to, and what it refers to,
// show nowhere.
export const numberFootnotes = (
  tokens: Token[],
  idPrefix: string,
): Footnote[] => {
  const notes = notesIn(tokens);
  if (notes.size === 0) {
    return [];
  }
  const footnotes = new Map<string, Footnote>();
  const number = (refs: readonly FootnoteRefToken[]) => {
    for (const ref of refs) {
      const label = footnoteLabel(ref.label);
      const note = notes.get(label);
      if (!note) {
        continue;
      }
      let footnote = footnotes.get(label);
      if (!footnote) {
        const next = footnotes.size + 1;
        footnote = {
          number: next,
          id: `${idPrefix}fn-${next}`,
          note,
          refIds: [],
        };
        footnotes.set(label, footnote);
      }
      const repeat = footnote.refIds.length;
      ref.number = footnote.number;
      ref.noteId = footnote.id;
      ref.id = `${idPrefix}fnref-${footnote.number}${repeat ? `-${repeat + 1}` : ''}`;
      footnote.refIds.push(ref.id);
    }
  };
  number(refsIn(tokens));
  // The notes that show, in order, each read once: one may refer to a note not yet shown.
  for (const footnote of footnotes.values()) {
    number(refsIn(footnote.note.tokens));
  }
  return [...footnotes.values()];
};
