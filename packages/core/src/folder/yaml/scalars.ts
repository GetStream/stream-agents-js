import { ConfigurationError } from '../../errors/index.js';
import type { Leaf } from './tree.js';

const YAML_ESCAPES: Record<string, string> = {
  '0': '\0',
  a: '\x07',
  b: '\b',
  t: '\t',
  '\t': '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
  e: '\x1b',
  ' ': ' ',
  '"': '"',
  '/': '/',
  '\\': '\\',
  N: '\u0085',
  _: '\u00a0',
  L: '\u2028',
  P: '\u2029',
};

const YAML_HEX_ESCAPES: Record<string, number> = { x: 2, u: 4, U: 8 };

/** The text of a quoted scalar: `''` in single quotes and a backslash escape in double quotes are one character. */
export function unquote(word: string, key: string, where: string): string {
  const body = word.slice(1, -1);
  if (word.startsWith("'")) {
    return body.replaceAll("''", "'");
  }
  let collected = '';
  for (let at = 0; at < body.length; at++) {
    const char = body.charAt(at);
    if (char !== '\\') {
      collected += char;
      continue;
    }
    const escape = body.charAt(++at);
    const digits = YAML_HEX_ESCAPES[escape];
    if (digits !== undefined) {
      const code = body.slice(at + 1, at + 1 + digits);
      if (
        !new RegExp(`^[0-9a-fA-F]{${digits}}$`).test(code) ||
        parseInt(code, 16) > 0x10ffff
      ) {
        throw new ConfigurationError(
          `${where}: ${key}: ${word} has \\${escape}${code}, which is not a code point: \\x takes 2 hex digits, \\u 4 and \\U 8, up to 10FFFF`,
        );
      }
      collected += String.fromCodePoint(parseInt(code, 16));
      at += digits;
    } else if (escape in YAML_ESCAPES) {
      collected += YAML_ESCAPES[escape];
    } else {
      throw new ConfigurationError(
        `${where}: ${key}: ${word} has \\${escape}, which YAML does not take in double quotes: write \\\\${escape} or use single quotes`,
      );
    }
  }
  return collected;
}

/** A scalar as YAML types it: a quoted one is text, and an unquoted one may be null, a boolean or a number. */
export function typedScalar(word: string, key: string, where: string): Leaf {
  if (/^(["']).*\1$/.test(word)) {
    return unquote(word, key, where);
  }
  if (/^(|~|null|Null|NULL)$/.test(word)) {
    return null;
  }
  if (/^(true|True|TRUE|false|False|FALSE)$/.test(word)) {
    return word.toLowerCase() === 'true';
  }
  if (/^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(word)) {
    return Number(word);
  }
  return word;
}

/**
 * A scalar kept as the text it is written as, so a phone number keeps its plus: a quoted one
 * unescaped as `typedScalar` does, and null for none.
 */
export function writtenScalar(word: string, key: string, where: string): Leaf {
  const typed = typedScalar(word, key, where);
  return typed === null || typeof typed === 'string' ? typed : word;
}

/** One value, unquoted. Nothing, `~` and `null` read as unset. */
export function scalar(value: string): string | undefined {
  if (value === '' || value === '~' || value === 'null') {
    return undefined;
  }
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return quoted ? (quoted[2] as string) : value;
}

/** A hash in a quoted scalar is text, not the start of a YAML comment. */
export function uncomment(line: string): string {
  let quote = '';
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quote) {
      if (char === '\\' && quote === '"') {
        index++;
      } else if (char === quote) {
        if (quote === "'" && line[index + 1] === "'") {
          index++;
        } else {
          quote = '';
        }
      }
    } else if (
      (char === '"' || char === "'") &&
      (index === 0 ||
        /\s/.test(line[index - 1]!) ||
        '[{,:'.includes(line[index - 1]!))
    ) {
      quote = char;
    } else if (char === '#' && (index === 0 || /\s/.test(line[index - 1]!))) {
      return line.slice(0, index);
    }
  }
  return line;
}
