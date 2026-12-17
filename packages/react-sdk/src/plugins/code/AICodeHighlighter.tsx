import { lazy } from 'react';

import type { AICodeHighlighterProps } from '../../index.js';
import { addLanguages } from './pendingLanguages.js';

// The highlighter loads only once a reply shows code in a language.
const CodeHighlighter = lazy(() => import('./CodeHighlighter.js'));

export type AICodeHighlighterOptions = {
  /**
   * More Prism languages to highlight, beyond those this plugin knows: the ones
   * `prism-react-renderer` comes with (JavaScript, TypeScript, JSX, Python, Go, Rust, Swift,
   * Kotlin, C, C++, SQL, CSS, HTML, Markdown, YAML, JSON, GraphQL and a few more), plus Bash,
   * Java, C#, Ruby, PHP, Dart, Scala, Docker, PowerShell, TOML, INI, diff, Lua, Perl, R, Elixir,
   * Haskell and Groovy from `prismjs`, each loaded the first time a reply uses it. Each is a
   * grammar as React Native takes them, such as from `refractor/<language>`, and brings
   * its own aliases.
   */
  readonly languages?: readonly unknown[] | undefined;
};

/** A fenced code block highlighted by Prism, with numbered lines. */
export const AICodeHighlighter = (props: AICodeHighlighterProps) => (
  <CodeHighlighter {...props} />
);
AICodeHighlighter.displayName = 'AICodeHighlighter';

/** Registers the options' languages, then highlights with them too. */
export const createAICodeHighlighter = ({
  languages = [],
}: AICodeHighlighterOptions = {}) => {
  addLanguages(languages);
  return AICodeHighlighter;
};
