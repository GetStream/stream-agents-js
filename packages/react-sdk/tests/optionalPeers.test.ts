// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(ROOT, 'src');
const PLUGINS = resolve(SRC, 'plugins');

const manifest = JSON.parse(
  readFileSync(resolve(ROOT, 'package.json'), 'utf8'),
) as {
  dependencies: Record<string, string>;
  exports: Record<string, string | { default: string }>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
};

// Each module entry's source, by its subpath: "./plugins/charts" is src/plugins/charts/index.ts.
const ENTRIES = Object.fromEntries(
  Object.entries(manifest.exports).flatMap(([subpath, target]) =>
    typeof target === 'object'
      ? [
          [
            subpath,
            resolve(
              SRC,
              `${target.default.replace(/^\.\/dist\//, '').replace(/\.js$/, '')}.ts`,
            ),
          ],
        ]
      : [],
  ),
);

// The libraries only a plugin uses, which an app installs only for the plugin it opts into.
const PLUGIN_PEERS: Readonly<Record<string, readonly string[]>> = {
  './plugins/charts': ['chart.js'],
  './plugins/code': ['prism-react-renderer', 'prismjs'],
};

const ALL_PEERS = Object.values(PLUGIN_PEERS).flat();

const IMPORT = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

const resolveLocal = (from: string, specifier: string) => {
  const base = resolve(dirname(from), specifier).replace(/\.js$/, '');
  return [`${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find(
    existsSync,
  );
};

/** The packages and the source files an entry reaches, through every import of every module. */
const reach = (entry: string) => {
  const files = new Set<string>();
  const packages = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (files.has(file)) {
      continue;
    }
    files.add(file);
    for (const [, specifier] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
      if (!specifier) {
        continue;
      }
      if (specifier.startsWith('.')) {
        const next = resolveLocal(file, specifier);
        if (next) {
          stack.push(next);
        }
      } else {
        packages.add(specifier);
      }
    }
  }
  return { files: [...files], packages: [...packages] };
};

const isOf = (specifier: string, name: string) =>
  specifier === name || specifier.startsWith(`${name}/`);

describe('optional plugins', () => {
  it('has an entry for every plugin folder', () => {
    expect(Object.keys(PLUGIN_PEERS).every((subpath) => ENTRIES[subpath])).toBe(
      true,
    );
  });

  it.each(
    Object.keys(ENTRIES).filter((subpath) => !subpath.startsWith('./plugins/')),
  )("never reaches a plugin or a plugin's library from %s", (subpath) => {
    const { files, packages } = reach(ENTRIES[subpath]!);

    expect(
      files
        .filter((file) => file.startsWith(PLUGINS))
        .map((file) => relative(SRC, file)),
    ).toEqual([]);
    expect(
      packages.filter((specifier) =>
        ALL_PEERS.some((peer) => isOf(specifier, peer)),
      ),
    ).toEqual([]);
  });

  it.each(Object.entries(PLUGIN_PEERS))(
    'keeps %s to its own libraries, %s',
    (subpath, peers) => {
      const { files, packages } = reach(ENTRIES[subpath]!);
      const folder = dirname(ENTRIES[subpath]!);

      for (const peer of peers) {
        expect(packages.some((specifier) => isOf(specifier, peer))).toBe(true);
      }
      expect(
        packages.filter((specifier) =>
          ALL_PEERS.some(
            (other) => !peers.includes(other) && isOf(specifier, other),
          ),
        ),
      ).toEqual([]);
      expect(
        files
          .filter(
            (file) => file.startsWith(PLUGINS) && !file.startsWith(folder),
          )
          .map((file) => relative(SRC, file)),
      ).toEqual([]);
    },
  );

  it("keeps plugins' libraries optional peers, and the old heavy ones out", () => {
    for (const peer of ALL_PEERS) {
      expect(manifest.peerDependencies[peer]).toBeDefined();
      expect(manifest.peerDependenciesMeta[peer]?.optional).toBe(true);
      expect(manifest.dependencies[peer]).toBeUndefined();
    }
    for (const gone of [
      'react-markdown',
      'remark-gfm',
      'react-syntax-highlighter',
      'use-sync-external-store',
    ]) {
      expect(manifest.dependencies[gone]).toBeUndefined();
      expect(manifest.peerDependencies[gone]).toBeUndefined();
    }
  });

  it("reads Markdown with marked's lexer only, never its unsanitized HTML", () => {
    const { files } = reach(ENTRIES['.']!);
    const markedImports = files.flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /import\s*{([^}]*)}\s*from\s*['"]marked['"]/g,
        ),
      ].flatMap(([, names]) =>
        names!.split(',').map((name) => name.trim().replace(/^type\s+/, '')),
      ),
    );

    expect(markedImports).toContain('Marked');
    expect(
      markedImports.filter((name) =>
        ['marked', 'parse', 'parser', 'Parser', 'Renderer'].includes(name),
      ),
    ).toEqual([]);
    expect(
      files.filter((file) =>
        /dangerouslySetInnerHTML|\.parse\(|\.parseInline\(/.test(
          file.includes('/markdown/') ? readFileSync(file, 'utf8') : '',
        ),
      ),
    ).toEqual([]);
  });
});
