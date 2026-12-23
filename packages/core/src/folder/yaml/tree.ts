import type { Declaration } from '../../agent/types.js';
import type { Schemas } from '../../client/client.js';
import { ConfigurationError } from '../../errors/index.js';

/** Takes a Go duration, and a bare number as seconds. */
export function parseDeadline(value: string, where: string): number {
  if (/^\d+(\.\d+)?$/.test(value)) {
    return Math.round(Number(value) * 1000);
  }

  if (!/^(?:\d+(?:\.\d+)?(?:ms|s|m|h))+$/.test(value)) {
    throw new ConfigurationError(
      `${where}: ${JSON.stringify(value)} is not a deadline`,
    );
  }
  const parts = value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g);
  const units: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60_000,
    h: 3_600_000,
  };
  let total = 0;
  for (const [, amount, unit] of parts) {
    total += Number(amount) * (units[unit as string] ?? 0);
  }
  return Math.round(total);
}

// lines holds the value's own lines as written, with indent and comments, for the readers of nested blocks.
export type Written = { inline: string; nested: string[]; lines: string[] };

export function knownKeys(
  item: Map<string, unknown>,
  keys: string[],
  what: string,
  where: string,
): void {
  for (const key of item.keys()) {
    if (!keys.includes(key)) {
      throw new ConfigurationError(
        `${where}: ${JSON.stringify(key)} is not something ${what} says; ${keys.join(', ')} are`,
      );
    }
  }
}

/**
 * Reads a value that should be text. A number or boolean written there is typed first and then printed, so
 * `1.50` reads as "1.5", `True` as "true" and `1e3` as "1000". The Go reader keeps the text as it was written.
 */
export function text(
  value: Tree<Leaf> | undefined,
  key: string,
  where: string,
): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'object') {
    throw new ConfigurationError(
      `${where}: ${key} is one value, not a list or a mapping`,
    );
  }
  return String(value);
}

/** A typed tree as JSON: a mapping becomes an object. */
export function plain(tree: Tree<Leaf>): unknown {
  if (tree instanceof Map) {
    return Object.fromEntries(
      [...tree].map(([key, value]) => [key, plain(value)]),
    );
  }
  return Array.isArray(tree) ? tree.map(plain) : tree;
}

/** How many lists and mappings may nest in a value read as a tree; a JSON Schema of 32 levels fits in it. */
export const MAX_NESTING = 64;

export function tooDeep(where: string, key: string): ConfigurationError {
  return new ConfigurationError(
    `${where}: ${key} nests more than ${MAX_NESTING} levels`,
  );
}

/** A value as agent.yaml writes it: a scalar, undefined for none, a list or a mapping. */
export type Tree<L = string | undefined> = L | Tree<L>[] | Map<string, Tree<L>>;

/** A scalar typed as YAML's core schema types it. */
export type Leaf = string | number | boolean | null;

export function refuseUnknown(
  keys: Iterable<string>,
  known: Set<string>,
  name: string,
  where: string,
): void {
  for (const key of keys) {
    if (!known.has(key)) {
      throw new ConfigurationError(
        `${where}: unknown ${name} setting ${JSON.stringify(key)}`,
      );
    }
  }
}

/** A whole number, as written: whether it is in range is the router's to say. */
export function whole(value: Tree, name: string, where: string): number {
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) {
    throw new ConfigurationError(`${where}: ${name} must be a whole number`);
  }
  return Number(value);
}

export function assign(
  declared: Declaration,
  key: string,
  value: string,
  _where: string,
): void {
  switch (key) {
    case 'mode':
      declared.mode = value as Schemas['AgentMode'];
      break;
    case 'role':
      declared.role = value as Schemas['AgentRole'];
      break;
    case 'sandbox':
      declared.sandbox = value as Schemas['Sandbox'];
      break;
    case 'harness':
      declared.harness = value as Schemas['Harness'];
      break;
    case 'prompt_cache_ttl':
      declared.promptCacheTtl = value as Schemas['PromptCacheTtl'];
      break;
    default:
      declared[key as 'name'] = value;
  }
}

/** A whole number of at least 1, which is every count a declaration takes. */
export function count(value: string, key: string, where: string): number {
  const counted = Number(value);
  if (!/^\d+$/.test(value) || counted < 1) {
    throw new ConfigurationError(
      `${where}: ${key} is a whole number of at least 1`,
    );
  }
  return counted;
}
