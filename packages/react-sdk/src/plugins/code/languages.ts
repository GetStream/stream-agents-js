import type { PrismLib } from 'prism-react-renderer';

// The grammars of `prismjs` an agent writes often that `prism-react-renderer` comes without, each
// loaded the first time a block is written in it, its own chunk. Keyed by every name a block may
// give it, such as `sh` for Bash.
const bash = () => import('prismjs/components/prism-bash.js');
const java = () => import('prismjs/components/prism-java.js');
const csharp = () => import('prismjs/components/prism-csharp.js');
const ruby = () => import('prismjs/components/prism-ruby.js');
const php = async () => {
  await import('prismjs/components/prism-markup-templating.js');
  await import('prismjs/components/prism-php.js');
};
const docker = () => import('prismjs/components/prism-docker.js');
const haskell = () => import('prismjs/components/prism-haskell.js');

const GRAMMARS: Readonly<Record<string, () => Promise<unknown>>> = {
  bash,
  sh: bash,
  shell: bash,
  zsh: bash,
  java,
  csharp,
  cs: csharp,
  dotnet: csharp,
  ruby,
  rb: ruby,
  php,
  dart: () => import('prismjs/components/prism-dart.js'),
  scala: async () => {
    await java();
    await import('prismjs/components/prism-scala.js');
  },
  docker,
  dockerfile: docker,
  powershell: () => import('prismjs/components/prism-powershell.js'),
  toml: () => import('prismjs/components/prism-toml.js'),
  ini: () => import('prismjs/components/prism-ini.js'),
  diff: () => import('prismjs/components/prism-diff.js'),
  lua: () => import('prismjs/components/prism-lua.js'),
  perl: () => import('prismjs/components/prism-perl.js'),
  r: () => import('prismjs/components/prism-r.js'),
  elixir: () => import('prismjs/components/prism-elixir.js'),
  haskell,
  hs: haskell,
  groovy: () => import('prismjs/components/prism-groovy.js'),
};

type Loading = { promise: Promise<void>; settled: boolean };

const loading = new WeakMap<PrismLib, Map<string, Loading>>();

// One grammar at a time: each reads the Prism it adds itself to from the global `Prism`, which is
// set only while it loads.
let queue: Promise<void> = Promise.resolve();

const load = (prism: PrismLib, grammar: () => Promise<unknown>) => {
  const run = async () => {
    const global = globalThis as { Prism?: unknown };
    const before = global.Prism;
    global.Prism = prism;
    try {
      await grammar();
    } finally {
      if (before === undefined) {
        delete global.Prism;
      } else {
        global.Prism = before;
      }
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
};

/**
 * Makes sure `prism` knows `language`: nothing when it does, or when no grammar of it is known
 * here; else suspends, for a `Suspense` around it, until its grammar loaded or failed to.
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
    const created: Loading = {
      promise: load(prism, grammar).then(
        () => {
          created.settled = true;
        },
        () => {
          created.settled = true;
        },
      ),
      settled: false,
    };
    entry = created;
    byLanguage.set(language, entry);
  }
  // A grammar that failed to load leaves the block plain rather than waiting for ever.
  if (!entry.settled) {
    throw entry.promise;
  }
};
