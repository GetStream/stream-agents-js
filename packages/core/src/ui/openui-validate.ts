import {
  parseOpenUIAssignment,
  scanOpenUIStatements,
} from './openui-program.js';

/** Validates balanced delimiters, root assignment, component arity, and reference reachability in OpenUI Lang. */
export function validateOpenUIProgram(
  program: string,
  knownArity?: ReadonlyMap<string, number>,
): string[] {
  const trimmed = program.trim();
  if (!trimmed) {
    return ['program is empty'];
  }
  const {
    statements: stmts,
    unclosed,
    unmatchedClose,
  } = scanOpenUIStatements(trimmed);
  if (unmatchedClose) {
    return ['unmatched closing bracket'];
  }
  if (unclosed) {
    return ['unclosed string or bracket'];
  }

  const defined = new Map<string, string>();
  const order: string[] = [];
  for (const stmt of stmts) {
    const split = parseOpenUIAssignment(stmt);
    if (!split) {
      return [`invalid statement ${JSON.stringify(stmt)}`];
    }
    defined.set(split.ident, split.rhs);
    order.push(split.ident);
  }
  if (!defined.has('root')) {
    return ['root is not defined'];
  }

  const problems: string[] = [];
  const used = new Set<string>(['root']);
  const tokenRegex = /\$?[A-Za-z_][A-Za-z0-9_]*/g;
  const reserved = new Set([
    'true',
    'false',
    'null',
    'Action',
    'Query',
    'Mutation',
  ]);

  for (const lhs of order) {
    const stripped = stripLiterals(defined.get(lhs) ?? '');
    let match: RegExpExecArray | null;
    tokenRegex.lastIndex = 0;
    while ((match = tokenRegex.exec(stripped)) !== null) {
      const tok = match[0];
      const start = match.index;
      const end = start + tok.length;
      const prev = start > 0 ? stripped[start - 1] : '';
      if (prev === '@' || prev === '.') {
        continue;
      }
      if (stripped.slice(end).trimStart().startsWith(':')) {
        continue;
      }
      if (reserved.has(tok)) {
        continue;
      }
      if (stripped[end] === '(') {
        if (knownArity && knownArity.size > 0) {
          const maxArgs = knownArity.get(tok);
          if (maxArgs === undefined) {
            problems.push(`unknown component ${tok}`);
          } else {
            const count = countCallArgs(stripped.slice(end));
            if (count > maxArgs) {
              problems.push(
                `${tok} passed ${count} arguments, max is ${maxArgs}`,
              );
            }
          }
        }
        continue;
      }
      if (defined.has(tok)) {
        used.add(tok);
      } else {
        problems.push(`${tok} is referenced but not defined`);
      }
    }
  }

  for (const lhs of order) {
    if (lhs !== 'root' && !lhs.startsWith('$') && !used.has(lhs)) {
      problems.push(`${lhs} is defined but never referenced`);
    }
  }
  return problems;
}

function stripLiterals(s: string): string {
  let out = '';
  let quote = '';
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = '';
        out += '"';
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += '"';
      continue;
    }
    out += ch;
  }
  return out;
}

function countCallArgs(suffix: string): number {
  if (!suffix.startsWith('(')) {
    return 0;
  }
  let depth = 0;
  let commas = 0;
  let hasContent = false;
  for (let i = 0; i < suffix.length; i++) {
    const ch = suffix[i]!;
    if (ch === '(' || ch === '[' || ch === '{') {
      if (depth === 1) {
        hasContent = true;
      }
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        return hasContent ? commas + 1 : 0;
      }
    } else if (ch === ',' && depth === 1) {
      commas++;
    } else if (depth === 1 && !/\s/.test(ch)) {
      hasContent = true;
    }
  }
  return 0;
}
