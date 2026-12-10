import React from 'react';

import type { AICodeHighlighterProps } from '../../index';
import { SyntaxHighlighter } from './SyntaxHighlighter';

/**
 * A fenced code block highlighted by Prism, in Prism's light theme: Bash, C, C++, C#, CSS, Dart,
 * diff, Docker, Go, GraphQL, Java, JavaScript, JSON, JSX, Kotlin, Markdown, HTML and XML,
 * Objective-C, PHP, Python, Ruby, Rust, SQL, Swift, TOML, TSX, TypeScript and YAML. Code in any
 * other language shows plain.
 */
export const AICodeHighlighter = ({
  code,
  language,
}: AICodeHighlighterProps) => (
  <SyntaxHighlighter language={language}>{code}</SyntaxHighlighter>
);
