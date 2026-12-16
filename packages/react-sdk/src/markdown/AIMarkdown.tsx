import { memo, useContext, useId, useMemo } from 'react';

import type { AIUIMediaURL } from '../generative-ui/AIUIMedia.js';
import { type AIMarkdownCodeBlocks, MarkdownPluginsScope } from './plugins.js';
import { ImageUrlContext } from './elements.js';
import { markdown, numberFootnotes } from './lexer.js';
import { Footnotes, renderTokens } from './render.js';

export type AIMarkdownProps = {
  /** The Markdown. */
  readonly children: string;
  /**
   * Views for code blocks of the languages they name, over those of the plugins around it, such
   * as the charts of `@stream-io/stream-agents-react/plugins/charts`.
   */
  readonly codeBlocks?: AIMarkdownCodeBlocks | undefined;
  /**
   * Which images the Markdown loads, over the nearest `AIMarkdownImageUrlProvider`'s: the URL to
   * load for an image's https address, or `null` to show it as a link. None loads by default.
   */
  readonly imageUrl?: AIUIMediaURL | undefined;
};

// Parsed again only when the Markdown changes: a reply that is done doesn't parse on every update
// of the conversation around it.
const MarkdownBody = memo(({ children }: { children: string }) => {
  const idPrefix = useId();
  const { footnotes, tokens } = useMemo(() => {
    const lexed = markdown.lexer(children);
    return { footnotes: numberFootnotes(lexed, idPrefix), tokens: lexed };
  }, [children, idPrefix]);
  return (
    <>
      {renderTokens(tokens)}
      {footnotes.length > 0 && <Footnotes footnotes={footnotes} />}
    </>
  );
});

MarkdownBody.displayName = 'MarkdownBody';

/**
 * Markdown as a reply shows it, GitHub's flavor: tables, task lists, strikethrough and links.
 * Code blocks show as code, highlighted and drawn as charts by the plugins an app opts into with
 * `AIMarkdownPluginsProvider`. HTML the agent wrote shows as text. Links of a protocol that is
 * not a web or email one, such as `javascript:`, are dropped. Images load only where `imageUrl`
 * allows them, and show as links to their addresses otherwise. Its styles are those of the
 * `StreamingMessageView` around it.
 */
export const AIMarkdown = ({
  children,
  codeBlocks,
  imageUrl,
}: AIMarkdownProps) => {
  const plugins = useMemo(
    () => (codeBlocks ? [{ codeBlocks }] : []),
    [codeBlocks],
  );
  const inherited = useContext(ImageUrlContext);
  return (
    <MarkdownPluginsScope plugins={plugins}>
      <ImageUrlContext.Provider value={imageUrl ?? inherited}>
        <MarkdownBody>{children}</MarkdownBody>
      </ImageUrlContext.Provider>
    </MarkdownPluginsScope>
  );
};
