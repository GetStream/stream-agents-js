// Prints the outline of each file given: its top-level declarations in order, each with its
// line span, size, whether it is exported, the first line of its JSDoc, and the other
// top-level declarations of the same file it refers to. For planning how to split a large
// module: declarations that refer only to each other are a piece that can move together.
//
//   node scripts/outline-module.mjs packages/core/src/session/session.ts [more files...]
//
// Lines read:   12-40     29L E Function     loadFolder  // Reads an agent folder.
//                              -> readInside, AGENT_FILE
// `E` marks an export; `->` lists the declarations of the same file it uses.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/** The top-level declarations of `text`, imports left out. */
export function outline(file, text) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const lineOf = (position) =>
    source.getLineAndCharacterOfPosition(position).line + 1;
  const declarations = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) continue;
    let kind = ts.SyntaxKind[statement.kind].replace(
      /Declaration|Statement/,
      '',
    );
    let names;
    if (statement.name) names = [statement.name.text];
    else if (ts.isVariableStatement(statement))
      names = statement.declarationList.declarations.map((declaration) =>
        declaration.name.getText(source),
      );
    else if (ts.isExportDeclaration(statement)) {
      kind = 'ReExport';
      names = [statement.getText(source).replace(/\s+/g, ' ').slice(0, 90)];
    } else
      names = [statement.getText(source).replace(/\s+/g, ' ').slice(0, 40)];
    const exported =
      ts.canHaveModifiers(statement) &&
      (ts.getModifiers(statement) ?? []).some(
        (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
      );
    const comment = statement.jsDoc?.[0]?.comment;
    const doc =
      typeof comment === 'string' ? comment.split('\n')[0].slice(0, 110) : '';
    declarations.push({
      statement,
      kind,
      names,
      exported,
      start: lineOf(statement.getStart(source)),
      end: lineOf(statement.end),
      doc,
    });
  }
  const topLevel = new Set(declarations.flatMap(({ names }) => names));
  return declarations.map(({ statement, ...declaration }) => {
    const uses = new Set();
    (function visit(node) {
      if (
        ts.isIdentifier(node) &&
        topLevel.has(node.text) &&
        !declaration.names.includes(node.text)
      )
        uses.add(node.text);
      ts.forEachChild(node, visit);
    })(statement);
    return { ...declaration, uses: [...uses] };
  });
}

function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error(
      'usage: node scripts/outline-module.mjs <file> [more files...]',
    );
    process.exit(1);
  }
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    console.log(`\n#### ${file} (${text.split('\n').length} lines)`);
    for (const { kind, names, exported, start, end, doc, uses } of outline(
      file,
      text,
    )) {
      const span = `${String(start).padStart(5)}-${String(end).padEnd(5)}`;
      const size = `${String(end - start + 1).padStart(4)}L`;
      console.log(
        `${span} ${size} ${exported ? 'E' : ' '} ${kind.padEnd(14)} ${names.join(',').slice(0, 60)}${doc ? `  // ${doc}` : ''}`,
      );
      if (uses.length > 0)
        console.log(`${' '.repeat(28)}-> ${uses.join(', ')}`);
    }
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
