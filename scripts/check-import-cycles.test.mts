import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { after, describe, it } from 'node:test';

import {
  ALLOWED,
  PACKAGES,
  cyclesOf,
  importGraph,
  problemsWith,
} from './check-import-cycles.mjs';

const made: string[] = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A package folder with a tsconfig and the given files under `src`. */
function fixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'import-cycles-'));
  made.push(dir);
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        verbatimModuleSyntax: true,
        strict: true,
      },
      include: ['src'],
    }),
  );
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, 'src', path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

function runtimeCycles(files: Record<string, string>) {
  const dir = fixture(files);
  const { src, graph } = importGraph(join(dir, 'tsconfig.json'));
  return cyclesOf(graph, ({ values }) => values).map((cycle) =>
    cycle.map((file) => relative(src, file)),
  );
}

describe('runtime import cycles', () => {
  it('finds two files importing values from each other', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts': "import { b } from './b.js';\nexport const a = () => b;\n",
        'b.ts': "import { a } from './a.js';\nexport const b = () => a;\n",
      }),
      [['a.ts', 'b.ts']],
    );
  });

  it('finds a cycle through a re-export and a folder', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts': "export { b } from './nested/b.js';\nexport const a = 1;\n",
        'nested/b.ts': "import { a } from '../a.js';\nexport const b = a;\n",
      }),
      [['a.ts', 'nested/b.ts']],
    );
  });

  it('counts a side-effect import as runtime', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts': "import './b.js';\nexport const a = 1;\n",
        'b.ts': "import { a } from './a.js';\nexport const b = a;\n",
      }),
      [['a.ts', 'b.ts']],
    );
  });

  it('leaves out type-only imports and exports', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts':
          "import type { B } from './b.js';\nexport type { B } from './b.js';\nexport const a = (b: B) => b;\n",
        'b.ts': "import { a } from './a.js';\nexport type B = typeof a;\n",
      }),
      [],
    );
  });

  it('leaves out an import whose every name is a type', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts':
          "import { type B } from './b.js';\nexport const a = (b: B) => b;\n",
        'b.ts': "import { a } from './a.js';\nexport type B = typeof a;\n",
      }),
      [],
    );
  });

  it('keeps an import that mixes a type and a value', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts':
          "import { type B, b } from './b.js';\nexport const a = (x: B) => x ?? b;\n",
        'b.ts':
          "import { a } from './a.js';\nexport type B = typeof a;\nexport const b = 1;\n",
      }),
      [['a.ts', 'b.ts']],
    );
  });

  it('leaves out a dynamic import', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts': "export const a = async () => (await import('./b.js')).b;\n",
        'b.ts': "import { a } from './a.js';\nexport const b = a;\n",
      }),
      [],
    );
  });

  it('groups a longer circle into one cycle', () => {
    assert.deepEqual(
      runtimeCycles({
        'a.ts': "import { b } from './b.js';\nexport const a = b;\n",
        'b.ts': "import { c } from './c.js';\nexport const b = c;\n",
        'c.ts': "import { a } from './a.js';\nexport const c = () => a;\n",
        'd.ts': "import { a } from './a.js';\nexport const d = a;\n",
      }),
      [['a.ts', 'b.ts', 'c.ts']],
    );
  });
});

describe('problemsWith', () => {
  it('accepts cycles that match the allowed list in any order', () => {
    assert.deepEqual(
      problemsWith('pkg', [['b.ts', 'a.ts']], [['a.ts', 'b.ts']]),
      [],
    );
  });

  it('reports a cycle the allowed list does not name', () => {
    const problems = problemsWith('pkg', [['a.ts', 'b.ts']]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /pkg: a runtime import cycle through 2 files/);
  });

  it('reports an allowed entry no cycle matches any more', () => {
    const problems = problemsWith('pkg', [], [['a.ts', 'b.ts']]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /gone or has changed/);
  });

  it('reports a cycle that grew past its allowed entry', () => {
    const problems = problemsWith(
      'pkg',
      [['a.ts', 'b.ts', 'c.ts']],
      [['a.ts', 'b.ts']],
    );
    assert.equal(problems.length, 2);
  });
});

describe('the allowed list', () => {
  it('names only checked packages', () => {
    for (const name of Object.keys(ALLOWED)) assert.ok(PACKAGES.includes(name));
  });
});
