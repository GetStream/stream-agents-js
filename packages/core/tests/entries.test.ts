import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const source = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const read = (file: string): string => readFileSync(join(source, file), 'utf8');
/** The declaration the suite's build emitted for a source file, next to this test's own output. */
const declarations = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const readDeclaration = (file: string): string =>
  readFileSync(join(declarations, file.replace(/\.tsx?$/, '.d.ts')), 'utf8');

/** `text` matched literally inside a regular expression. */
const escaped = (text: string): string =>
  text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** The source files `entry` reaches through its imports, type-only ones included. */
function reached(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, path] of read(file).matchAll(
      /from ["'](\.{1,2}\/[^"']+)\.js["']/g,
    )) {
      const base = join(dirname(file), path!);
      queue.push(
        existsSync(join(source, `${base}.ts`)) ? `${base}.ts` : `${base}.tsx`,
      );
    }
  }
  return seen;
}

/** The files `entry` reaches that import `name`, or one of its subpaths. */
function importing(entry: string, name: string): string[] {
  const pattern = new RegExp(`from ["']${escaped(name)}(/[^"']*)?["']`);
  return [...reached(entry)].filter((file) => pattern.test(read(file)));
}

/** A static import of `name` that loads it: any but `import type`. */
const VALUE_IMPORT = (name: string) =>
  new RegExp(
    `(?:^|\\n)(?:import|export)\\s+(?!type\\s)[^;]*?from ["']${escaped(name)}(/[^"']*)?["']`,
  );

/** The source files loading `entry` loads: its static imports and exports but types, followed. */
function loaded(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, path] of read(file).matchAll(
      /(?:^|\n)(?:import|export)\s+(?!type\s)[^;]*?from ["'](\.{1,2}\/[^"']+)\.js["']/g,
    )) {
      const base = join(dirname(file), path!);
      queue.push(
        existsSync(join(source, `${base}.ts`)) ? `${base}.ts` : `${base}.tsx`,
      );
    }
  }
  return seen;
}

const REACT_ENTRIES = ['react.ts', 'react/a2ui.ts', 'react/a2ui-engine.ts'];

/** The package's build, which the tests read only where it was built first. */
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

/** The files of the build that `entry` imports or declares, following relative imports. */
function built(entry: string): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, path] of readFileSync(join(dist, file), 'utf8').matchAll(
      /from ["'](\.{1,2}\/[^"']+)["']/g,
    )) {
      // A declaration names the module it declares by its `.js`.
      const next = join(dirname(file), path!);
      queue.push(
        file.endsWith('.d.ts') ? next.replace(/\.js$/, '.d.ts') : next,
      );
    }
  }
  return seen;
}

describe('the modules each entry reaches', () => {
  it('never reach the optional @stream-io/video-client, which only the /video entry needs', () => {
    for (const entry of ['index.ts', 'chat.ts', ...REACT_ENTRIES]) {
      const offending = importing(entry, '@stream-io/video-client');
      assert.deepEqual(
        offending,
        [],
        `${entry} reaches it through ${offending.join(', ')}`,
      );
    }
  });

  it('keep the /voice entry free of Stream Video, in its sources and its declarations', () => {
    const offending = importing('voice.ts', '@stream-io/video-client');
    assert.deepEqual(
      offending,
      [],
      `voice.ts reaches it through ${offending.join(', ')}`,
    );
    const pattern = new RegExp(
      `from ["']${escaped('@stream-io/video-client')}(/[^"']*)?["']`,
    );
    const declaring = [...reached('voice.ts')].filter((file) =>
      pattern.test(readDeclaration(file)),
    );
    assert.deepEqual(
      declaring,
      [],
      `voice.ts declares it in ${declaring.join(', ')}`,
    );
  });

  it("keep the /voice entry off the /video entry's call, whose code is its own", () => {
    const offending = [...reached('voice.ts')].filter(
      (file) =>
        file === 'video.ts' ||
        /^voice\/(session|state|state-types|camera-sampling)\.ts$/.test(file),
    );
    assert.deepEqual(offending, [], `voice.ts reaches ${offending.join(', ')}`);
  });

  it(
    'build a /voice entry that neither imports nor declares Stream Video',
    { skip: !existsSync(join(dist, 'voice.js')) && 'the package is not built' },
    () => {
      for (const entry of ['voice.js', 'voice.d.ts']) {
        const offending = [...built(entry)].filter((file) =>
          /["']@stream-io\/video-client(\/[^"']*)?["']/.test(
            readFileSync(join(dist, file), 'utf8'),
          ),
        );
        assert.deepEqual(
          offending,
          [],
          `${entry} reaches it through ${offending.join(', ')}`,
        );
        assert.ok(
          ![...built(entry)].some((file) => /^video\.(js|d\.ts)$/.test(file)),
          `${entry} reaches the /video entry`,
        );
      }
    },
  );

  it('keep React behind the React entries', () => {
    for (const entry of [
      'index.ts',
      'chat.ts',
      'node.ts',
      'video.ts',
      'voice.ts',
    ]) {
      const offending = [...reached(entry)].filter(
        (file) =>
          file.endsWith('.tsx') ||
          /from ["']react(\/[^"']*)?["']/.test(read(file)),
      );
      assert.deepEqual(
        offending,
        [],
        `${entry} reaches React through ${offending.join(', ')}`,
      );
    }
  });

  it('keep the React entries free of Stream Chat, React Native and the side-effect entries', () => {
    for (const entry of REACT_ENTRIES) {
      const offending = importing(entry, 'react-native');
      assert.deepEqual(
        offending,
        [],
        `${entry} reaches react-native through ${offending.join(', ')}`,
      );
      // Stream Chat's types are read where no declaration names them (the readers of an app's own
      // channel, checked against stream-chat 9 and 10): nothing loads it, and no declaration
      // these entries publish imports it.
      for (const name of ['stream-chat', 'stream-chat-v9']) {
        const loading = [...loaded(entry)].filter((file) =>
          VALUE_IMPORT(name).test(read(file)),
        );
        assert.deepEqual(
          loading,
          [],
          `${entry} loads ${name} through ${loading.join(', ')}`,
        );
        const pattern = new RegExp(`from ["']${escaped(name)}(/[^"']*)?["']`);
        const declaring = [...reached(entry)].filter((file) =>
          pattern.test(readDeclaration(file)),
        );
        assert.deepEqual(
          declaring,
          [],
          `${entry} declares ${name} in ${declaring.join(', ')}`,
        );
      }
      const sideEffects = [...reached(entry)].filter(
        (file) => file === 'chat.ts' || file === 'video.ts',
      );
      assert.deepEqual(
        sideEffects,
        [],
        `${entry} reaches ${sideEffects.join(', ')}`,
      );
    }
  });

  it('let a view load the A2UI core late: the /react/a2ui-engine entry never reaches it', () => {
    // What a web renderer imports before a reply shows A2UI. The core comes with `/react/a2ui`,
    // which the view loads later.
    for (const entry of ['react/a2ui-engine.ts']) {
      const offending = [...loaded(entry)].filter((file) =>
        VALUE_IMPORT('@a2ui/web_core').test(read(file)),
      );
      assert.deepEqual(
        offending,
        [],
        `${entry} loads it through ${offending.join(', ')}`,
      );
    }
  });

  it('leave the optional @a2ui/web_core to the /react/a2ui entry', () => {
    const offending = importing('react.ts', '@a2ui/web_core');
    assert.deepEqual(
      offending,
      [],
      `react.ts reaches it through ${offending.join(', ')}`,
    );
  });

  it('touch no browser global when a React module loads, so React Native and servers can import them', () => {
    const files = (dir: string): string[] =>
      readdirSync(join(source, dir), { withFileTypes: true }).flatMap((item) =>
        item.isDirectory()
          ? files(join(dir, item.name))
          : /\.tsx?$/.test(item.name)
            ? [join(dir, item.name)]
            : [],
      );
    const offending = ['react.ts', ...files('react')].flatMap((file) =>
      read(file)
        .split('\n')
        .filter((line) =>
          /^[^\s/*].*(?<![\w$./"'`])(window|document|navigator)\./.test(line),
        )
        .map((line) => `${file}: ${line}`),
    );
    assert.deepEqual(offending, []);
  });
});
