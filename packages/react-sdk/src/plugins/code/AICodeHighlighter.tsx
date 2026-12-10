import type { PrismLib } from 'prism-react-renderer';
import { lazy } from 'react';

import type { AICodeHighlighterProps } from '../../index.js';

// The highlighter loads only once a reply shows code in a language.
const CodeHighlighter = lazy(() => import('./CodeHighlighter.js'));

export type AICodeHighlighterOptions = {
  /**
   * The Prism to highlight with, for languages beyond those this plugin knows: the ones
   * `prism-react-renderer` comes with (JavaScript, TypeScript, JSX, Python, Go, Rust, Swift,
   * Kotlin, C, C++, SQL, CSS, HTML, Markdown, YAML, JSON, GraphQL and a few more), plus Bash,
   * Java, C#, Ruby, PHP, Dart, Scala, Docker, PowerShell, TOML, INI, diff, Lua, Perl, R, Elixir,
   * Haskell and Groovy from `prismjs`, each loaded the first time a reply uses it.
   */
  readonly prism?: PrismLib | undefined;
};

const make = (prism: PrismLib | undefined) => {
  const Highlighter = (props: AICodeHighlighterProps) => (
    <CodeHighlighter {...props} prism={prism} />
  );
  Highlighter.displayName = 'AICodeHighlighter';
  return Highlighter;
};

/** A fenced code block highlighted by Prism, with numbered lines. */
export const AICodeHighlighter = make(undefined);

// One component per Prism: a new one on every call would remount every highlighted block
// whenever an app builds its plugins again, such as on each render.
const byPrism = new WeakMap<PrismLib, typeof AICodeHighlighter>();

/**
 * A highlighter for the agent's code blocks, on Prism, with the options it is made with. The
 * same options give the same component, however often it is called.
 */
export const createAICodeHighlighter = ({
  prism,
}: AICodeHighlighterOptions = {}) => {
  if (!prism) {
    return AICodeHighlighter;
  }
  let highlighter = byPrism.get(prism);
  if (!highlighter) {
    highlighter = make(prism);
    byPrism.set(prism, highlighter);
  }
  return highlighter;
};
