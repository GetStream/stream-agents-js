import { ConfigurationError } from '../../errors/index.js';
import { flow } from './flow.js';
import {
  scalar,
  typedScalar,
  uncomment,
  unquote,
  writtenScalar,
} from './scalars.js';
import {
  type Leaf,
  MAX_NESTING,
  tooDeep,
  type Tree,
  type Written,
} from './tree.js';

/** A block list whose items are each a scalar alias or a mapping of keys to what they say. */
export function listed(
  lines: string[],
  key: string,
  noun: string,
  where: string,
): { alias?: string; keys: Map<string, Written> }[] {
  const items: { alias?: string; keys: Map<string, Written> }[] = [];
  let itemColumn = -1;
  let keyColumn = -1;
  let value: Written | undefined;
  for (const line of lines) {
    const trimmed = uncomment(line).trim();
    if (!trimmed || trimmed.startsWith('#')) {
      value?.lines.push(line);
      continue;
    }
    const column = line.length - line.trimStart().length;
    let body = trimmed;
    let at = column;
    if (itemColumn < 0 || column <= itemColumn) {
      if (trimmed !== '-' && !trimmed.startsWith('- ')) {
        throw new ConfigurationError(`${where}: ${key} should be a list`);
      }
      itemColumn = column;
      body = trimmed.slice(1).trim();
      items.push({ keys: new Map() });
      value = undefined;
      keyColumn = -1;
      if (!body) {
        continue;
      }
      if (!/^[A-Za-z_][\w-]*:(\s|$)/.test(body)) {
        (items.at(-1) as { alias?: string }).alias = body;
        continue;
      }
      at = column + trimmed.length - body.length;
    }

    const item = items.at(-1) as (typeof items)[number];
    if (keyColumn < 0) {
      keyColumn = at;
    }
    if (at > keyColumn && value && item.alias === undefined) {
      value.nested.push(body);
      value.lines.push(line);
      continue;
    }
    const entry = /^([A-Za-z_][\w-]*):(?:\s+(.*))?$/.exec(body);
    if (at !== keyColumn || !entry || item.alias !== undefined) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(trimmed)} belongs to no ${noun}`,
      );
    }
    value = { inline: (entry[2] ?? '').trim(), nested: [], lines: [] };
    item.keys.set(entry[1] as string, value);
  }
  return items;
}

/**
 * What a key says, on its line or in the lines under it, as a tree of the text written there.
 * Undefined when it says nothing.
 */
export function writtenTree(
  lines: string[],
  inline: string,
  key: string,
  where: string,
): Tree<Leaf> | undefined {
  const nested = lines.filter((line) => uncomment(line).trim());
  if (scalar(inline) !== undefined) {
    const said = [inline, ...nested.map((line) => uncomment(line).trim())];
    return flow(said.join(' '), key, where, writtenScalar);
  }
  return nested.length > 0
    ? blockTree(lines, key, where, writtenScalar)
    : undefined;
}

/** Reads indented YAML into a tree. Scalars are typed as YAML types them, unless `leaf` reads them. */
export function blockTree(
  lines: string[],
  key: string,
  where: string,
  leaf: typeof typedScalar = typedScalar,
): Tree<Leaf> {
  const rows = [...lines];
  let at = 0;
  const unreadable = (line: string): ConfigurationError =>
    new ConfigurationError(
      `${where}: ${key}: ${JSON.stringify(line.trim())} cannot be read`,
    );
  const indent = (line: string): number =>
    line.length - line.trimStart().length;
  const blank = (line: string): boolean => !uncomment(line).trim();
  const dash = (line: string): boolean => /^-(\s|$)/.test(line.trim());
  const skip = (): void => {
    while (at < rows.length && blank(rows[at] as string)) {
      at++;
    }
  };
  // A value written after its key or its dash, with the lines indented under it.
  const after = (said: string, column: number): Tree<Leaf> => {
    if (/^[|>][-+]?$/.test(said)) {
      const body: string[] = [];
      while (
        at < rows.length &&
        (!(rows[at] as string).trim() || indent(rows[at] as string) > column)
      ) {
        body.push(rows[at++] as string);
      }
      return block(body, said);
    }
    if (said.startsWith('[') || said.startsWith('{')) {
      const parts = [said];
      while (
        at < rows.length &&
        (blank(rows[at] as string) || indent(rows[at] as string) > column)
      ) {
        parts.push(uncomment(rows[at++] as string).trim());
      }
      return flow(parts.join(' '), key, where, leaf);
    }
    skip();
    if (at < rows.length && indent(rows[at] as string) > column) {
      throw unreadable(rows[at] as string);
    }
    return leaf(said, key, where);
  };
  let depth = 0;
  const node = (): Tree<Leaf> => {
    if (++depth > MAX_NESTING) {
      throw tooDeep(where, key);
    }
    const read = branch();
    depth--;
    return read;
  };
  const branch = (): Tree<Leaf> => {
    skip();
    const column = indent(rows[at] as string);
    if (dash(rows[at] as string)) {
      const items: Tree<Leaf>[] = [];
      for (
        skip();
        at < rows.length &&
        indent(rows[at] as string) === column &&
        dash(rows[at] as string);
        skip()
      ) {
        const line = rows[at] as string;
        const start =
          column +
          1 +
          (line.slice(column + 1).length -
            line.slice(column + 1).trimStart().length);
        const said = uncomment(line.slice(start)).trim();
        if (!said) {
          at++;
          skip();
          items.push(
            at < rows.length && indent(rows[at] as string) > column
              ? node()
              : null,
          );
        } else if (MAPPING_KEY.test(said)) {
          // The item's first key starts its mapping, at the column it is written at.
          rows[at] = ' '.repeat(start) + line.slice(start);
          items.push(node());
        } else {
          at++;
          items.push(after(said, column));
        }
      }
      return items;
    }
    const mapped = new Map<string, Tree<Leaf>>();
    for (
      skip();
      at < rows.length && indent(rows[at] as string) >= column;
      skip()
    ) {
      const line = rows[at] as string;
      const entry = MAPPING_KEY.exec(uncomment(line).trim());
      if (indent(line) > column || !entry) {
        throw unreadable(line);
      }
      const given = entry[1] as string;
      const name =
        (/^(["']).*\1$/.test(given)
          ? unquote(given, key, where)
          : scalar(given)) ?? '';
      if (mapped.has(name)) {
        throw new ConfigurationError(
          `${where}: ${key}: ${JSON.stringify(name)} is written twice`,
        );
      }
      at++;
      const said = (entry[2] ?? '').trim();
      if (said) {
        mapped.set(name, after(said, column));
        continue;
      }
      skip();
      const next = rows[at];
      const nested =
        next !== undefined &&
        (indent(next) > column || (indent(next) === column && dash(next)));
      mapped.set(name, nested ? node() : null);
    }
    return mapped;
  };

  const read = node();
  skip();
  if (at < rows.length) {
    throw unreadable(rows[at] as string);
  }
  return read;
}

/** MAPPING_KEY matches a key and the rest of its line. A JSON Schema key may be quoted or start with $. */
const MAPPING_KEY = /^("[^"]*"|'[^']*'|[^\s"'#[\]{},:][^:]*?):(?:\s+(.*))?$/;

/**
 * A `|` block keeps its line breaks and a `>` block folds them into spaces, a blank line
 * still breaking. Either ends in one newline, or none when written `|-` or `>-`.
 */
export function block(lines: string[], style: string): string {
  const written = [...lines];
  while (written.length > 0 && !(written.at(-1) as string).trim()) {
    written.pop();
  }
  const indent = Math.min(
    ...written
      .filter((one) => one.trim())
      .map((one) => one.length - one.trimStart().length),
  );
  const body = written.map((one) => (one.trim() ? one.slice(indent) : ''));

  let bodyText = body.join('\n');
  if (style.startsWith('>')) {
    bodyText = body.reduce(
      (folded, one, at) =>
        at === 0
          ? one
          : one === ''
            ? `${folded}\n`
            : `${folded}${body[at - 1] === '' ? '' : ' '}${one}`,
      '',
    );
  }
  return style.endsWith('-') || !bodyText ? bodyText : `${bodyText}\n`;
}

export function listItem(line: string, key: string, where: string): string {
  if (!line.startsWith('-')) {
    throw new ConfigurationError(`${where}: ${key} should be a list`);
  }
  return scalar(uncomment(line.slice(1)).trim()) ?? '';
}

export function mapping(
  nested: string[],
  inline: string,
  key: string,
  where: string,
): Record<string, string> {
  if (inline) {
    throw new ConfigurationError(`${where}: ${key} should be a mapping`);
  }
  const mapped: Record<string, string> = {};
  for (const line of nested) {
    const entry = /^([^:\s][^:]*):(?:\s+(.*))?$/.exec(line);
    if (!entry) {
      throw new ConfigurationError(`${where}: ${key} should be a mapping`);
    }
    mapped[(entry[1] as string).trim()] = scalar((entry[2] ?? '').trim()) ?? '';
  }
  return mapped;
}

/** Whether a line is under the key at `column`: deeper, or a list at the key's own column, as YAML allows. */
export function ownsLine(
  line: string,
  column: number,
  inline: string,
): boolean {
  const indent = line.length - line.trimStart().length;
  return (
    indent > column ||
    (indent === column && !inline && /^-(\s|$)/.test(line.trim()))
  );
}
