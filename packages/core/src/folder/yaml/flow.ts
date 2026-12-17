import { ConfigurationError } from '../../errors/index.js';
import { scalar, typedScalar, unquote } from './scalars.js';
import { MAX_NESTING, tooDeep, type Tree } from './tree.js';

/**
 * Reads a value written in YAML's flow style, `{from_ms: 0, bar: 0.97}` or `[one, two]`,
 * nested as deep as it goes, or a scalar on its own.
 */
export function flow<L = string | undefined>(
  input: string,
  key: string,
  where: string,
  leaf: (word: string, key: string, where: string) => L = scalar as (
    word: string,
  ) => L,
): Tree<L> {
  let at = 0;
  let depth = 0;
  const typed = (leaf as unknown) === typedScalar;
  const unreadable = (): ConfigurationError =>
    new ConfigurationError(
      `${where}: ${key} cannot be read from ${JSON.stringify(input)}`,
    );
  // A quote is escaped by an odd number of backslashes before it.
  const escaped = (quoteAt: number): boolean => {
    let slashes = 0;
    while (input.charAt(quoteAt - 1 - slashes) === '\\') {
      slashes++;
    }
    return slashes % 2 === 1;
  };
  const space = (): void => {
    while (/\s/.test(input.charAt(at))) {
      at++;
    }
  };
  // A scalar runs to whatever closes what it is in, unless it is quoted.
  const word = (ends: string): string => {
    space();
    const start = at;
    const quote = input.charAt(at);
    if (quote === '"' || quote === "'") {
      // Typed values may hold the quote itself, as '' or \" ; the others end at the next quote.
      let close = input.indexOf(quote, at + 1);
      while (
        typed &&
        close >= 0 &&
        (quote === "'" ? input.charAt(close + 1) === "'" : escaped(close))
      ) {
        close = input.indexOf(quote, close + (quote === "'" ? 2 : 1));
      }
      if (close < 0) {
        throw unreadable();
      }
      at = close + 1;
      return input.slice(start, at);
    }
    while (at < input.length && !ends.includes(input.charAt(at))) {
      at++;
    }
    return input.slice(start, at).trim();
  };
  const value = (ends: string): Tree<L> => {
    space();
    const open = input.charAt(at);
    if (open !== '{' && open !== '[') {
      return leaf(word(ends), key, where);
    }
    at++;
    if (++depth > MAX_NESTING) {
      throw tooDeep(where, key);
    }
    const close = open === '{' ? '}' : ']';
    const mapped = new Map<string, Tree<L>>();
    const items: Tree<L>[] = [];
    space();
    while (input.charAt(at) !== close) {
      if (open === '[') {
        items.push(value(',]'));
      } else {
        const given = word(':,}');
        const name = typed
          ? /^(["']).*\1$/.test(given)
            ? unquote(given, key, where)
            : scalar(given)
          : scalar(given);
        if (!name || input.charAt(at) !== ':') {
          throw unreadable();
        }
        at++;
        mapped.set(name, value(',}'));
      }
      space();
      if (input.charAt(at) === ',') {
        at++;
        space();
      } else if (input.charAt(at) !== close) {
        throw unreadable();
      }
    }
    at++;
    depth--;
    return open === '{' ? mapped : items;
  };

  const read = value('');
  space();
  if (at < input.length) {
    throw unreadable();
  }
  return read;
}

export function flowList(value: string, key: string, where: string): string[] {
  // flow reads a comma inside a quoted item as part of it.
  const parsed = /^\[.*\]$/.test(value) ? flow(value, key, where) : undefined;
  if (
    !Array.isArray(parsed) ||
    parsed.some((item) => item !== undefined && typeof item !== 'string')
  ) {
    throw new ConfigurationError(`${where}: ${key} should be a list`);
  }
  return parsed.map((item) => (typeof item === 'string' ? item : ''));
}
