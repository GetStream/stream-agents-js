import { Fragment, type MouseEvent, type ReactNode } from 'react';
import type { MarkedToken, Token, Tokens } from 'marked';
import { safeLinkOrMailUrl } from '../internal/urls.js';
import { useAgentTranslation } from '../i18n/index.js';
import { CodeBlock, Image, languageOf, Link } from './elements.js';
import type { Footnote, FootnoteRefToken } from './lexer.js';
import { alignOf, decodeEntities, linkHrefOf, plainTextOf } from './tokens.js';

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

export const renderTokens = (
  tokens: readonly Token[] | undefined,
): ReactNode[] =>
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
export const Footnotes = ({
  footnotes,
}: {
  footnotes: readonly Footnote[];
}) => {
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
