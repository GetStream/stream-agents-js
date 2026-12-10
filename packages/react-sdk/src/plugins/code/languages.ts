import { Prism as DEFAULT_PRISM, type PrismLib } from 'prism-react-renderer';

// The names a block may give a language, by the one Prism knows it by.
const ALIASES: Readonly<Record<string, string>> = {
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  cs: 'csharp',
  dotnet: 'csharp',
  rb: 'ruby',
  dockerfile: 'docker',
  hs: 'haskell',
};

/** The name Prism knows a block's language by: `Bash` and `zsh` are `bash`. */
export const canonicalLanguage = (language: string) => {
  const lower = language.toLowerCase();
  return Object.hasOwn(ALIASES, lower) ? (ALIASES[lower] ?? lower) : lower;
};

type Grammar = {
  readonly load: () => Promise<unknown>;
  // Every language it adds, what it builds on included, for a Prism of the app's own to get.
  readonly languages: readonly string[];
};

const defineGrammar = (
  language: string,
  load: () => Promise<unknown>,
  builtOn: readonly string[] = [],
): Grammar => ({ load, languages: [...builtOn, language] });

const java = () => import('prismjs/components/prism-java.js');

// The grammars of `prismjs` an agent writes often that `prism-react-renderer` comes without,
// each loaded the first time a block is written in it, its own chunk.
const GRAMMARS: Readonly<Record<string, Grammar>> = {
  bash: defineGrammar('bash', () => import('prismjs/components/prism-bash.js')),
  java: defineGrammar('java', java),
  csharp: defineGrammar(
    'csharp',
    () => import('prismjs/components/prism-csharp.js'),
  ),
  ruby: defineGrammar('ruby', () => import('prismjs/components/prism-ruby.js')),
  php: defineGrammar(
    'php',
    async () => {
      await import('prismjs/components/prism-markup-templating.js');
      await import('prismjs/components/prism-php.js');
    },
    ['markup-templating'],
  ),
  dart: defineGrammar('dart', () => import('prismjs/components/prism-dart.js')),
  scala: defineGrammar(
    'scala',
    async () => {
      await java();
      await import('prismjs/components/prism-scala.js');
    },
    ['java'],
  ),
  docker: defineGrammar(
    'docker',
    () => import('prismjs/components/prism-docker.js'),
  ),
  powershell: defineGrammar(
    'powershell',
    () => import('prismjs/components/prism-powershell.js'),
  ),
  toml: defineGrammar('toml', () => import('prismjs/components/prism-toml.js')),
  ini: defineGrammar('ini', () => import('prismjs/components/prism-ini.js')),
  diff: defineGrammar('diff', () => import('prismjs/components/prism-diff.js')),
  lua: defineGrammar('lua', () => import('prismjs/components/prism-lua.js')),
  perl: defineGrammar('perl', () => import('prismjs/components/prism-perl.js')),
  r: defineGrammar('r', () => import('prismjs/components/prism-r.js')),
  elixir: defineGrammar(
    'elixir',
    () => import('prismjs/components/prism-elixir.js'),
  ),
  haskell: defineGrammar(
    'haskell',
    () => import('prismjs/components/prism-haskell.js'),
  ),
  groovy: defineGrammar(
    'groovy',
    () => import('prismjs/components/prism-groovy.js'),
  ),
};

type Hook = Parameters<PrismLib['hooks']['add']>[1];
type Hooks = Record<string, Hook[]>;

type Source = {
  // The Prism that has the grammar: `prism-react-renderer`'s, or one the app loaded it into.
  readonly prism: PrismLib | undefined;
  // What the grammar added to its hooks, such as PHP's for code inside markup.
  readonly hooks: Hooks;
};

const hooksOf = (prism: PrismLib) =>
  (prism.hooks as unknown as { all: Hooks }).all;

// One grammar at a time: each adds itself to the global `Prism`, set only while it loads.
let queue: Promise<unknown> = Promise.resolve();

const sources = new Map<string, Promise<Source>>();

// A grammar module runs once however often it is imported, so it is loaded into one Prism,
// `prism-react-renderer`'s, and any other is given what that one got.
const sourceOf = (language: string, grammar: Grammar) => {
  let source = sources.get(language);
  if (!source) {
    const run = async (): Promise<Source> => {
      const global = globalThis as { Prism?: PrismLib };
      const before = global.Prism;
      const counts = Object.fromEntries(
        Object.entries(hooksOf(DEFAULT_PRISM)).map(([name, list]) => [
          name,
          list.length,
        ]),
      );
      global.Prism = DEFAULT_PRISM;
      try {
        await grammar.load();
      } finally {
        if (before === undefined) {
          delete global.Prism;
        } else {
          global.Prism = before;
        }
      }
      if (DEFAULT_PRISM.languages[language]) {
        const hooks = Object.fromEntries(
          Object.entries(hooksOf(DEFAULT_PRISM)).map(([name, list]) => [
            name,
            list.slice(counts[name] ?? 0),
          ]),
        );
        return { prism: DEFAULT_PRISM, hooks };
      }
      // The module had run before, into a Prism of the app's own: the global one.
      return {
        prism: before?.languages?.[language] ? before : undefined,
        hooks: {},
      };
    };
    source = queue.then(run, run);
    queue = source.catch(() => {});
    sources.set(language, source);
  }
  return source;
};

const ensure = async (prism: PrismLib, language: string, grammar: Grammar) => {
  const source = await sourceOf(language, grammar);
  const from = source.prism;
  if (!from || from === prism || prism.languages[language]) {
    return;
  }
  for (const name of grammar.languages) {
    if (!prism.languages[name] && from.languages[name]) {
      prism.languages[name] = from.languages[name];
    }
  }
  for (const [name, callbacks] of Object.entries(source.hooks)) {
    for (const callback of callbacks) {
      prism.hooks.add(name, callback);
    }
  }
};

type Loading = { promise: Promise<void>; settled: boolean };

const loading = new WeakMap<PrismLib, Map<string, Loading>>();

/**
 * Makes sure `prism` knows `language`, a canonical name: nothing when it does, or when no
 * grammar of it is known here; else suspends, for a `Suspense` around it, until its grammar
 * loaded or failed to.
 */
export const useGrammar = (prism: PrismLib, language: string) => {
  if (prism.languages[language]) {
    return;
  }
  const grammar = Object.hasOwn(GRAMMARS, language)
    ? GRAMMARS[language]
    : undefined;
  if (!grammar) {
    return;
  }
  let byLanguage = loading.get(prism);
  if (!byLanguage) {
    byLanguage = new Map();
    loading.set(prism, byLanguage);
  }
  let entry = byLanguage.get(language);
  if (!entry) {
    const created: Loading = { promise: Promise.resolve(), settled: false };
    const settle = () => {
      created.settled = true;
    };
    created.promise = ensure(prism, language, grammar).then(settle, settle);
    entry = created;
    byLanguage.set(language, entry);
  }
  // A grammar that failed to load leaves the block plain rather than waiting for ever.
  if (!entry.settled) {
    throw entry.promise;
  }
};
