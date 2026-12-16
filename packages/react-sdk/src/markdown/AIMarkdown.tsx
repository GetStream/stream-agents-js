import {
  createContext,
  Fragment,
  memo,
  type MouseEvent,
  type ReactNode,
  useContext,
  useId,
  useMemo,
} from 'react';
import { decodeNamedCharacterReference } from 'decode-named-character-reference';
import { Marked, type MarkedToken, type Token, type Tokens } from 'marked';

import type { AIUIMediaURL } from '../generative-ui/AIUIMedia.js';
import { safeLinkOrMailUrl, safeLinkUrl } from '../internal/urls.js';
import { useAgentTranslation } from '../i18n/index.js';
import {
  type AIMarkdownCodeBlocks,
  AIMarkdownLazyView,
  MarkdownPluginsScope,
  useMarkdownPlugins,
} from './plugins.js';

export type AIMarkdownProps = {
  /** The Markdown. */
  readonly children: string;
  /**
   * Views for code blocks of the languages they name, over those of the plugins around it, such
   * as the charts of `@stream-io/stream-agents-react/plugins/charts`.
   */
  readonly codeBlocks?: AIMarkdownCodeBlocks | undefined;
  /**
   * Which images the Markdown loads, over the nearest `AIMarkdownImageUrlProvider`'s: the URL to
   * load for an image's https address, or `null` to show it as a link. None loads by default.
   */
  readonly imageUrl?: AIUIMediaURL | undefined;
};

/** Code shown plain: without a highlighter, while it loads, or when it can't. */
const PlainCode = ({ code }: { code: string }) => (
  <pre className="str-agents__syntax-highlighter-pre">
    <code className="str-agents__syntax-highlighter-code">{code}</code>
  </pre>
);

/** A fenced code block: highlighted by a plugin's highlighter, drawn by a plugin's view of its language. */
const CodeBlock = ({
  code,
  language,
}: {
  code: string;
  language: string | undefined;
}) => {
  const { codeBlocks, highlighter: Highlighter } = useMarkdownPlugins();
  const plain = <PlainCode code={code} />;
  // Code in no language goes to the highlighter as plain text, so it shows as code in one does.
  const shown = Highlighter ? (
    <AIMarkdownLazyView fallback={plain} resetKey={code}>
      <Highlighter code={code} language={language ?? 'text'} />
    </AIMarkdownLazyView>
  ) : (
    plain
  );
  if (!language) {
    return shown;
  }
  // The language is the agent's, in any case, such as `ChartJS`: one such as `constructor` must
  // not find what every object has.
  const key = Object.hasOwn(codeBlocks, language)
    ? language
    : language.toLowerCase();
  const View = Object.hasOwn(codeBlocks, key) ? codeBlocks[key] : undefined;
  return View ? <View data={code} fallback={shown} /> : shown;
};

// A fence's language is its info string's first word, such as `ts` of "```ts title=a.ts".
const languageOf = (info: string | undefined) =>
  info?.trim().match(/^([\w-]+)/)?.[1];

// Whether what renders is inside a link, where an image can't become another one.
const InLinkContext = createContext(false);

// Links the agent wrote open beside the conversation, never in its place.
const Link = ({
  children,
  href,
  title,
}: {
  children: ReactNode;
  href: string | undefined;
  title: string | undefined;
}) => (
  <a href={href} rel="noopener noreferrer" target="_blank" title={title}>
    <InLinkContext.Provider value={true}>{children}</InLinkContext.Provider>
  </a>
);

const ImageUrlContext = createContext<AIUIMediaURL | undefined>(undefined);

export type AIMarkdownImageUrlProviderProps = {
  /**
   * The URL to load for an image's address, which is always https, or `null` to show the image
   * as a link. `aiUIPublicMediaURL` loads those on public hosts.
   */
  readonly imageUrl: AIUIMediaURL | undefined;
  readonly children?: ReactNode;
};

/**
 * Sets which images load in the agent's Markdown inside it: replies, thinking and the text of
 * the UI it writes. The counterpart of iOS's `aiMarkdownImageLoading`.
 *
 * ```tsx
 * <AIMarkdownImageUrlProvider imageUrl={(url) => (url.hostname === "images.example.com" ? url : null)}>
 *   <AgentSessionView state={state} />
 * </AIMarkdownImageUrlProvider>
 * ```
 */
export const AIMarkdownImageUrlProvider = ({
  children,
  imageUrl,
}: AIMarkdownImageUrlProviderProps) => (
  <ImageUrlContext.Provider value={imageUrl}>
    {children}
  </ImageUrlContext.Provider>
);

// The address to load an image from: only one served over https, and only as `imageUrl` decides.
const imageSourceOf = (
  src: string | undefined,
  imageUrl: AIUIMediaURL | undefined,
) => {
  if (!src || !imageUrl) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || !url.host) {
    return undefined;
  }
  const decided = imageUrl(url.href);
  return safeLinkUrl(
    decided === null || decided === undefined ? undefined : String(decided),
  );
};

const hostOf = (src: string | undefined) => {
  try {
    return src ? new URL(src).host : undefined;
  } catch {
    return undefined;
  }
};

/**
 * An image the agent wrote: loaded only where the app allows it, since loading one sends a
 * request to whatever address the model wrote. Else a link to it, opened only when the person
 * follows it, and plain words inside another link or for an address that is not a web one.
 */
const Image = ({
  alt,
  src,
  title,
}: {
  alt: string;
  src: string | undefined;
  title: string | undefined;
}) => {
  const { t } = useAgentTranslation();
  const imageUrl = useContext(ImageUrlContext);
  const inLink = useContext(InLinkContext);
  const loaded = imageSourceOf(src, imageUrl);
  if (loaded) {
    return (
      <img
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        src={loaded}
        title={title}
      />
    );
  }
  const description = alt || hostOf(src) || '';
  const label = description
    ? t(
        'message.markdown.imageLink.accessibilityLabel',
        'Image: {{ description }}',
        {
          description,
        },
      )
    : t('message.attachment.image.label', 'Image');
  const href = safeLinkUrl(src);
  if (!href || inLink) {
    return <span>{label}</span>;
  }
  return (
    <a href={href} rel="noopener noreferrer" target="_blank" title={title}>
      {label}
    </a>
  );
};

// The lexer only: Markdown is read into tokens and each token drawn as a React element, so what
// the agent wrote is text and attributes React escapes, never HTML. `marked`'s own HTML output,
// which it does not sanitize, is never made.
const markdown = new Marked({ gfm: true, breaks: false });

// GitHub's footnotes, which `marked` doesn't read: `[^label]` in the text, and its note as
// `[^label]: text` on a line of its own, anywhere a paragraph may start, quoted or in a list too.
// The note runs on over the lines that follow it, as a paragraph would, and over the indented
// ones after a blank line.
type FootnoteToken = {
  readonly type: 'footnote';
  readonly raw: string;
  readonly label: string;
  readonly tokens: Token[];
};

type FootnoteRefToken = {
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
const notesIn = (tokens: readonly Token[]) => {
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

type Footnote = {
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
const numberFootnotes = (tokens: Token[], idPrefix: string): Footnote[] => {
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

// A footnote's links scroll within the reply and leave the page's address alone, which an app's
// router may read.
const scrollTo = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
  const target = event.currentTarget.ownerDocument.getElementById(id);
  if (target) {
    event.preventDefault();
    target.scrollIntoView({ block: 'nearest' });
  }
};

const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

// Every entity HTML names, `&mdash;` and `&rarr;` as much as `&amp;`; numbered ones by number.
const ENTITY = /&(?:([a-zA-Z][a-zA-Z\d]*)|#(\d+)|#[xX]([\da-fA-F]+));/g;

// The characters the entities in text and addresses stand for, as a page shows them. React
// escapes what this answers again, so decoding never makes markup.
const decodeEntities = (text: string): string => {
  if (!text.includes('&')) {
    return text;
  }
  return text.replace(
    ENTITY,
    (
      match,
      named: string | undefined,
      decimal: string | undefined,
      hex: string | undefined,
    ) => {
      if (named) {
        return decodeNamedCharacterReference(named) || match;
      }
      const code = decimal
        ? Number.parseInt(decimal, 10)
        : hex
          ? Number.parseInt(hex, 16)
          : -1;
      if (code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        return '�';
      }
      return String.fromCodePoint(code);
    },
  );
};

// A link's address as written, its entities decoded so `java&#115;cript:` is read as the
// `javascript:` it is, then let through only when it is a web or email one.
const linkHrefOf = (href: string | undefined) =>
  safeLinkOrMailUrl(href === undefined ? undefined : decodeEntities(href));

// An image's description as words, without the Markdown it is written in: `![**Map** of
// [Paris](https://p.io)](map.png)` is described as "Map of Paris".
const plainTextOf = (tokens: readonly Token[]): string =>
  tokens
    .map((token) => {
      switch (token.type) {
        case 'text':
        case 'escape':
          return 'tokens' in token && token.tokens
            ? plainTextOf(token.tokens)
            : decodeEntities(token.text as string);
        case 'codespan':
          return token.text as string;
        case 'br':
          return ' ';
        case 'link':
          return token.autolink
            ? (token.text as string)
            : plainTextOf((token as Tokens.Link).tokens);
        case 'image':
          return plainTextOf((token as Tokens.Image).tokens);
        case 'footnoteRef':
          return '';
        default:
          return 'tokens' in token && Array.isArray(token.tokens)
            ? plainTextOf(token.tokens)
            : token.raw;
      }
    })
    .join('');

// A table cell's alignment, from the few the lexer reads: never a style the agent wrote.
const alignOf = (align: Tokens.TableCell['align']) =>
  align === 'left' || align === 'center' || align === 'right'
    ? { textAlign: align }
    : undefined;

const renderTokens = (tokens: readonly Token[] | undefined): ReactNode[] =>
  tokens
    ? tokens.map((token, index) => renderToken(token as MarkedToken, index))
    : [];

// A paragraph's last spaces are not shown, as CommonMark says.
const renderParagraphTokens = (tokens: readonly Token[]): ReactNode[] => {
  const nodes = renderTokens(tokens);
  const lastIndex = nodes.length - 1;
  const last = nodes[lastIndex];
  if (typeof last === 'string') {
    nodes[lastIndex] = last.replace(/[ \t]+$/, '') || null;
  }
  return nodes;
};

const renderFootnoteRef = (ref: FootnoteRefToken, key: number): ReactNode =>
  ref.number === undefined || !ref.noteId ? (
    ref.raw
  ) : (
    <sup className="str-agents__footnote-ref" key={key}>
      <a href={`#${ref.noteId}`} id={ref.id} onClick={scrollTo(ref.noteId)}>
        {ref.number}
      </a>
    </sup>
  );

const renderToken = (token: MarkedToken, key: number): ReactNode => {
  const other = token as Token;
  if (other.type === 'footnote') {
    // Drawn under the reply, by `Footnotes`.
    return null;
  }
  if (other.type === 'footnoteRef') {
    return renderFootnoteRef(other as FootnoteRefToken, key);
  }
  switch (token.type) {
    case 'space':
    case 'def':
      return null;
    case 'heading': {
      const Tag = HEADINGS[Math.min(Math.max(token.depth, 1), 6) - 1] ?? 'h6';
      return <Tag key={key}>{renderTokens(token.tokens)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderParagraphTokens(token.tokens)}</p>;
    case 'text':
      return token.tokens ? (
        <Fragment key={key}>{renderTokens(token.tokens)}</Fragment>
      ) : (
        decodeEntities(token.text)
      );
    case 'escape':
      return decodeEntities(token.text);
    case 'strong':
      return <strong key={key}>{renderTokens(token.tokens)}</strong>;
    case 'em':
      return <em key={key}>{renderTokens(token.tokens)}</em>;
    case 'del':
      return <del key={key}>{renderTokens(token.tokens)}</del>;
    case 'codespan':
      // A code span's text is shown as written, entities and all, as CommonMark says.
      return (
        <code className="str-agents__code" key={key}>
          {token.text}
        </code>
      );
    case 'code':
      return (
        <CodeBlock
          code={token.text}
          key={key}
          language={languageOf(token.lang)}
        />
      );
    case 'br':
      return <br key={key} />;
    case 'hr':
      return <hr key={key} />;
    case 'blockquote':
      return <blockquote key={key}>{renderTokens(token.tokens)}</blockquote>;
    case 'checkbox':
      return (
        <Fragment key={key}>
          <input
            checked={token.checked}
            disabled
            readOnly
            type="checkbox"
          />{' '}
        </Fragment>
      );
    case 'list': {
      const items = token.items.map((item: Tokens.ListItem, index) => (
        <li className={item.task ? 'task-list-item' : undefined} key={index}>
          {renderTokens(item.tokens)}
        </li>
      ));
      if (token.ordered) {
        const start =
          typeof token.start === 'number' && token.start !== 1
            ? token.start
            : undefined;
        return (
          <ol key={key} start={start}>
            {items}
          </ol>
        );
      }
      return <ul key={key}>{items}</ul>;
    }
    case 'list_item':
      return <li key={key}>{renderTokens(token.tokens)}</li>;
    case 'table':
      return (
        <table key={key}>
          <thead>
            <tr>
              {token.header.map((cell: Tokens.TableCell, index) => (
                <th key={index} style={alignOf(cell.align)}>
                  {renderTokens(cell.tokens)}
                </th>
              ))}
            </tr>
          </thead>
          {token.rows.length > 0 && (
            <tbody>
              {token.rows.map((row: Tokens.TableCell[], rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell: Tokens.TableCell, cellIndex) => (
                    <td key={cellIndex} style={alignOf(cell.align)}>
                      {renderTokens(cell.tokens)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      );
    case 'link':
      return (
        <Link
          // An autolink's address is as literal as its words: `a&amp;b` stays `a&amp;b`.
          href={
            token.autolink
              ? safeLinkOrMailUrl(token.href)
              : linkHrefOf(token.href)
          }
          key={key}
          title={token.title ? decodeEntities(token.title) : undefined}
        >
          {token.autolink ? token.text : renderTokens(token.tokens)}
        </Link>
      );
    case 'image':
      return (
        <Image
          alt={plainTextOf(token.tokens)}
          key={key}
          src={token.href ? decodeEntities(token.href) : undefined}
          title={token.title ? decodeEntities(token.title) : undefined}
        />
      );
    case 'html':
      // HTML the agent wrote is shown as the text it is, never made into elements.
      return token.block ? <p key={key}>{token.raw.trimEnd()}</p> : token.raw;
    default:
      // A token of a kind not drawn above shows as the text it was read from.
      return (token as Token).raw;
  }
};

// The notes a reply refers to, under it, each with links back to where it is referred to.
const Footnotes = ({ footnotes }: { footnotes: readonly Footnote[] }) => {
  const { t } = useAgentTranslation();
  return (
    <section
      aria-label={t('message.markdown.footnotes.label', 'Footnotes')}
      className="str-agents__footnotes"
    >
      <ol>
        {footnotes.map(({ id, note, number, refIds }) => {
          const back = refIds.map((refId, index) => (
            <Fragment key={refId}>
              {' '}
              <a
                aria-label={t(
                  'message.markdown.footnoteBack.accessibilityLabel',
                  'Back to reference {{ label }}',
                  {
                    label: index === 0 ? `${number}` : `${number}-${index + 1}`,
                  },
                )}
                className="str-agents__footnote-back"
                href={`#${refId}`}
                onClick={scrollTo(refId)}
              >
                ↩
              </a>
            </Fragment>
          ));
          const content = note.tokens.filter((token) => token.type !== 'space');
          const last = content.at(-1);
          return (
            <li id={id} key={id}>
              {last?.type === 'paragraph' ? (
                <>
                  {renderTokens(content.slice(0, -1))}
                  <p>
                    {renderParagraphTokens((last as Tokens.Paragraph).tokens)}
                    {back}
                  </p>
                </>
              ) : (
                <>
                  {renderTokens(content)}
                  {back}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
};

// Parsed again only when the Markdown changes: a reply that is done doesn't parse on every update
// of the conversation around it.
const MarkdownBody = memo(({ children }: { children: string }) => {
  const idPrefix = useId();
  const { footnotes, tokens } = useMemo(() => {
    const lexed = markdown.lexer(children);
    return { footnotes: numberFootnotes(lexed, idPrefix), tokens: lexed };
  }, [children, idPrefix]);
  return (
    <>
      {renderTokens(tokens)}
      {footnotes.length > 0 && <Footnotes footnotes={footnotes} />}
    </>
  );
});
MarkdownBody.displayName = 'MarkdownBody';

/**
 * Markdown as a reply shows it, GitHub's flavor: tables, task lists, strikethrough and links.
 * Code blocks show as code, highlighted and drawn as charts by the plugins an app opts into with
 * `AIMarkdownPluginsProvider`. HTML the agent wrote shows as text. Links of a protocol that is
 * not a web or email one, such as `javascript:`, are dropped. Images load only where `imageUrl`
 * allows them, and show as links to their addresses otherwise. Its styles are those of the
 * `StreamingMessageView` around it.
 */
export const AIMarkdown = ({
  children,
  codeBlocks,
  imageUrl,
}: AIMarkdownProps) => {
  const plugins = useMemo(
    () => (codeBlocks ? [{ codeBlocks }] : []),
    [codeBlocks],
  );
  const inherited = useContext(ImageUrlContext);
  return (
    <MarkdownPluginsScope plugins={plugins}>
      <ImageUrlContext.Provider value={imageUrl ?? inherited}>
        <MarkdownBody>{children}</MarkdownBody>
      </ImageUrlContext.Provider>
    </MarkdownPluginsScope>
  );
};
