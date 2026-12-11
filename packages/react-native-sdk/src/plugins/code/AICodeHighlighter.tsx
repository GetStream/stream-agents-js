import React from 'react';
import type { AICodeHighlighterProps } from '../../index';
import { registerLanguages } from './languages';
import { SyntaxHighlighter } from './SyntaxHighlighter';

export type AICodeHighlighterOptions = {
  /**
   * More Prism languages to highlight, beyond those this plugin knows: Bash, C, C++, C#, CSS,
   * Dart, diff, Docker, Elixir, Go, GraphQL, Groovy, Haskell, INI, Java, JavaScript, JSON, JSX,
   * Kotlin, Lua, Markdown, HTML and XML, Objective-C, Perl, PHP, PowerShell, Python, R, Ruby,
   * Rust, Scala, SQL, Swift, TOML, TSX, TypeScript and YAML. Each is a grammar from
   * `react-syntax-highlighter/dist/esm/languages/prism/<language>`, and brings its own aliases.
   */
  readonly languages?: readonly unknown[] | undefined;
};

/**
 * A fenced code block highlighted by Prism, in Prism's light theme. Code in a language it doesn't
 * know shows plain.
 */
export const AICodeHighlighter = ({
  code,
  language,
}: AICodeHighlighterProps) => (
  <SyntaxHighlighter language={language.toLowerCase()}>
    {code}
  </SyntaxHighlighter>
);

/** Registers the options' languages, then highlights with them too. */
export const createAICodeHighlighter = ({
  languages = [],
}: AICodeHighlighterOptions = {}) => {
  registerLanguages(languages);
  return AICodeHighlighter;
};
