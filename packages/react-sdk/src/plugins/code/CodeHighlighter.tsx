import { Highlight, Prism, type PrismLib } from 'prism-react-renderer';

import type { AICodeHighlighterProps } from '../../index.js';
import { canonicalLanguage, useGrammar } from './languages.js';

// Each token is named by its classes only: the stylesheet colors them, never a theme's inline styles.
const join = (...names: (string | undefined)[]) =>
  names.filter(Boolean).join(' ');

/**
 * A code block, highlighted by Prism with numbered lines. Loaded only once a reply shows one,
 * and a language `prism-react-renderer` comes without, such as Bash, only once a block is
 * written in it. A language Prism doesn't know shows as plain text.
 */
const CodeHighlighter = ({
  code,
  language,
  prism = Prism,
}: AICodeHighlighterProps & { prism?: PrismLib | undefined }) => {
  const name = canonicalLanguage(language);
  useGrammar(prism, name);
  return (
    <Highlight code={code} language={name} prism={prism}>
      {({ className, getLineProps, getTokenProps, tokens }) => (
        <pre className={join('str-agents__syntax-highlighter-pre', className)}>
          <code
            className={join('str-agents__syntax-highlighter-code', className)}
          >
            {tokens.map((line, lineIndex) => {
              const { className: lineClass } = getLineProps({ line });
              return (
                <span className={lineClass} key={lineIndex}>
                  <span aria-hidden="true" className="linenumber">
                    {lineIndex + 1}
                  </span>
                  {line.map((token, tokenIndex) => {
                    // An empty line's one token is its line break, which the line ends with below.
                    if (token.empty) {
                      return null;
                    }
                    const { children, className: tokenClass } = getTokenProps({
                      token,
                    });
                    return (
                      <span className={tokenClass} key={tokenIndex}>
                        {children}
                      </span>
                    );
                  })}
                  {lineIndex < tokens.length - 1 ? '\n' : null}
                </span>
              );
            })}
          </code>
        </pre>
      )}
    </Highlight>
  );
};

export default CodeHighlighter;
