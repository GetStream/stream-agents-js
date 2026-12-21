import { decodeNamedCharacterReference } from 'decode-named-character-reference';
import type { Token, Tokens } from 'marked';
import { safeLinkOrMailUrl } from '../internal/urls.js';

// Every entity HTML names, `&mdash;` and `&rarr;` as much as `&amp;`; numbered ones by number.
const ENTITY = /&(?:([a-zA-Z][a-zA-Z\d]*)|#(\d+)|#[xX]([\da-fA-F]+));/g;

// The characters the entities in text and addresses stand for, as a page shows them. React
// escapes what this answers again, so decoding never makes markup.
export const decodeEntities = (text: string): string => {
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
export const linkHrefOf = (href: string | undefined) =>
  safeLinkOrMailUrl(href === undefined ? undefined : decodeEntities(href));

// An image's description as words, without the Markdown it is written in: `![**Map** of
// [Paris](https://p.io)](map.png)` is described as "Map of Paris".
export const plainTextOf = (tokens: readonly Token[]): string =>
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
export const alignOf = (align: Tokens.TableCell['align']) =>
  align === 'left' || align === 'center' || align === 'right'
    ? { textAlign: align }
    : undefined;
