// Fails when a package's source imports itself in a circle at runtime: a module that, through
// the values it imports, ends up importing the module it started from. Such a circle makes what
// a module sees at load time depend on which file was loaded first, which is how a class turns
// out `undefined` in one bundler and not another.
//
// Only value imports count. With `verbatimModuleSyntax` a type-only import is erased, so it
// never runs; a dynamic `import()` runs later, once every module has loaded. Both are left out.
// The circles of types alone are counted and shown with `--types`, for reading only.
//
//   node scripts/check-import-cycles.mjs           fails on a cycle ALLOWED does not name
//   node scripts/check-import-cycles.mjs --types   also lists the circles of type imports
//
// Modules are resolved as each package's tsconfig resolves them, so `.js` specifiers, folder
// indexes and `paths` all land where the compiler lands them.

import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The packages whose `src` is checked, by folder under `packages/`. */
export const PACKAGES = ['core', 'react-sdk', 'react-native-sdk'];

/**
 * The cycles still waiting to be untied, by package, each as its files relative to `src`,
 * sorted. Delete an entry in the change that unties it: a stale entry fails the check too, so
 * this list only ever shrinks.
 */
export const ALLOWED = {
  core: [
    ['branches.ts', 'chat-connection.ts'],
    ['client.ts', 'connections.ts', 'dispatch.ts'],
  ],
  'react-sdk': [
    [
      'composer/SuggestionCardDeck.tsx',
      'message/AIMessagePartView.tsx',
      'message/AssistantMessageItem.tsx',
      'message/UserMessageItem.tsx',
      'session/AgentSessionComponentFactory.tsx',
      'session/MessageList.tsx',
    ],
  ],
  'react-native-sdk': [
    [
      'composer/SuggestionCardDeck.tsx',
      'message/AIMessagePartView.tsx',
      'message/AssistantMessageItem.tsx',
      'message/UserMessageItem.tsx',
      'session/AgentSessionComponentFactory.tsx',
      'session/MessageList.tsx',
    ],
  ],
};

/** Whether an import or export runs: it brings in at least one value, or only runs the module. */
function isRuntime(statement) {
  if (ts.isImportDeclaration(statement)) {
    const clause = statement.importClause;
    if (!clause) return true; // `import './x.js'` runs the module for its effects.
    if (clause.isTypeOnly) return false;
    if (clause.name) return true;
    const bindings = clause.namedBindings;
    if (!bindings) return true;
    if (ts.isNamespaceImport(bindings)) return true;
    // `import {} from` is erased like a type import; `import { type A, B }` keeps B.
    return bindings.elements.some((element) => !element.isTypeOnly);
  }
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) return false;
    const clause = statement.exportClause;
    if (!clause || ts.isNamespaceExport(clause)) return true;
    return clause.elements.some((element) => !element.isTypeOnly);
  }
  return false;
}

/**
 * The import graph of the files under `<package>/src` that `tsconfigPath` includes: each file
 * to the files of the same `src` it imports, split into value and type-only edges.
 */
export function importGraph(tsconfigPath) {
  const config = ts.getParsedCommandLineOfConfigFile(
    tsconfigPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
        );
      },
    },
  );
  const src = join(dirname(resolve(tsconfigPath)), 'src') + sep;
  const host = ts.createCompilerHost(config.options);
  const files = config.fileNames
    .map((file) => resolve(file))
    .filter((file) => file.startsWith(src) && !file.endsWith('.d.ts'));
  const graph = new Map();
  for (const file of files) {
    const text = ts.sys.readFile(file) ?? '';
    const source = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    const values = new Set();
    const types = new Set();
    for (const statement of source.statements) {
      if (
        !(
          ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
        ) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      )
        continue;
      const resolved = ts.resolveModuleName(
        statement.moduleSpecifier.text,
        file,
        config.options,
        host,
      ).resolvedModule;
      if (!resolved || resolved.isExternalLibraryImport) continue;
      const target = resolve(resolved.resolvedFileName);
      if (!target.startsWith(src) || target.endsWith('.d.ts')) continue;
      (isRuntime(statement) ? values : types).add(target);
    }
    for (const target of values) types.delete(target);
    graph.set(file, { values, types });
  }
  return { src, graph };
}

/**
 * The circles of `graph` along the edges `edgesOf` picks: its strongly connected components of
 * more than one file, each sorted. Tarjan's algorithm, kept iterative so a deep graph cannot
 * overflow the stack.
 */
export function cyclesOf(graph, edgesOf) {
  let next = 0;
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const found = [];
  for (const start of graph.keys()) {
    if (index.has(start)) continue;
    const work = [[start, [...edgesOf(graph.get(start))]]];
    index.set(start, next);
    low.set(start, next++);
    stack.push(start);
    onStack.add(start);
    while (work.length > 0) {
      const frame = work[work.length - 1];
      const [node, edges] = frame;
      const target = edges.shift();
      if (target !== undefined) {
        if (!graph.has(target)) continue;
        if (!index.has(target)) {
          index.set(target, next);
          low.set(target, next++);
          stack.push(target);
          onStack.add(target);
          work.push([target, [...edgesOf(graph.get(target))]]);
        } else if (onStack.has(target)) {
          low.set(node, Math.min(low.get(node), index.get(target)));
        }
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1][0];
        low.set(parent, Math.min(low.get(parent), low.get(node)));
      }
      if (low.get(node) === index.get(node)) {
        const component = [];
        let member;
        do {
          member = stack.pop();
          onStack.delete(member);
          component.push(member);
        } while (member !== node);
        if (component.length > 1) found.push(component.sort());
      }
    }
  }
  return found;
}

/**
 * What is wrong with `cycles` against `allowed`, as lines to print: each cycle `allowed` does not
 * name, and each entry of `allowed` no cycle matches any more. Empty when both agree.
 */
export function problemsWith(name, cycles, allowed = []) {
  const key = (files) => [...files].sort().join('\n');
  const known = new Set(allowed.map(key));
  const seen = new Set(cycles.map(key));
  const problems = [];
  for (const cycle of cycles) {
    if (!known.has(key(cycle))) {
      problems.push(
        `${name}: a runtime import cycle through ${cycle.length} files:\n${cycle.map((file) => `    ${file}`).join('\n')}`,
      );
    }
  }
  for (const entry of allowed) {
    if (!seen.has(key(entry))) {
      problems.push(
        `${name}: ALLOWED names a cycle that is gone or has changed; delete or update it in scripts/check-import-cycles.mjs:\n${entry.map((file) => `    ${file}`).join('\n')}`,
      );
    }
  }
  return problems;
}

function main() {
  const showTypes = process.argv.includes('--types');
  const problems = [];
  for (const name of PACKAGES) {
    const { src, graph } = importGraph(
      join(root, 'packages', name, 'tsconfig.json'),
    );
    const named = (cycle) => cycle.map((file) => relative(src, file));
    const runtime = cyclesOf(graph, ({ values }) => values).map(named);
    problems.push(...problemsWith(name, runtime, ALLOWED[name]));
    const summary = `${name}: ${graph.size} files, ${runtime.length} runtime cycle(s)`;
    if (!showTypes) {
      console.log(summary);
      continue;
    }
    const typed = cyclesOf(graph, ({ values, types }) => [
      ...values,
      ...types,
    ]).map(named);
    console.log(
      `${summary}, ${typed.length} cycle(s) counting type imports${typed.length ? ` (sizes ${typed.map((cycle) => cycle.length).join(', ')})` : ''}`,
    );
    for (const cycle of typed) console.log(`    ${cycle.join(', ')}`);
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
