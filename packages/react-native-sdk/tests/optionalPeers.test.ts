import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const SRC = resolve(ROOT, 'src');
const PLUGINS = resolve(SRC, 'plugins');

const manifest = JSON.parse(
  readFileSync(resolve(ROOT, 'package.json'), 'utf8'),
) as {
  dependencies: Record<string, string>;
  exports: Record<string, string | { default: string }>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
};

// Each module entry's source, by its subpath: "./plugins/charts" is src/plugins/charts/index.ts.
const ENTRIES = Object.fromEntries(
  Object.entries(manifest.exports).flatMap(([subpath, target]) =>
    typeof target === 'object'
      ? [[subpath, resolve(ROOT, target.default)]]
      : [],
  ),
);

// The libraries only a plugin uses, which an app installs only for the plugin it opts into.
// Skia is not one of them: voice draws with it too.
const PLUGIN_PEERS: Readonly<Record<string, readonly string[]>> = {
  './plugins/charts': ['victory-native'],
  './plugins/code': ['react-syntax-highlighter'],
};

const ALL_PEERS = Object.values(PLUGIN_PEERS).flat();

const IMPORT =
  /(?:from\s+|import\s*\(\s*|import\s+|require\(\s*)['"]([^'"]+)['"]/g;

const resolveLocal = (from: string, specifier: string) => {
  const base = resolve(dirname(from), specifier);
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

const usesPeer = (packages: readonly string[], peer: string) =>
  packages.some((name) => name === peer || name.startsWith(`${peer}/`));

describe('optional plugin peers', () => {
  it('has a source file for every module entry', () => {
    for (const source of Object.values(ENTRIES)) {
      expect(existsSync(source)).toBe(true);
    }
  });

  it.each(
    Object.keys(ENTRIES).filter((subpath) => !subpath.startsWith('./plugins/')),
  )('keeps %s off every plugin and its libraries', (subpath) => {
    const { files, packages } = reach(ENTRIES[subpath]!);

    expect(
      files
        .filter((file) => file.startsWith(PLUGINS))
        .map((file) => relative(SRC, file)),
    ).toEqual([]);
    expect(ALL_PEERS.filter((peer) => usesPeer(packages, peer))).toEqual([]);
  });

  it.each(Object.entries(PLUGIN_PEERS))(
    'gives %s libraries the app installs only for it',
    (subpath, peers) => {
      const { packages } = reach(ENTRIES[subpath]!);

      for (const peer of peers) {
        expect(usesPeer(packages, peer)).toBe(true);
        expect(manifest.dependencies[peer]).toBeUndefined();
        expect(manifest.peerDependenciesMeta[peer]?.optional).toBe(true);
      }
    },
  );
});
