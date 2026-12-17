import { createContext, type ReactNode, useContext } from 'react';

import type { AIUIMediaURL } from '../generative-ui/AIUIMedia.js';
import { safeLinkUrl } from '../internal/urls.js';
import { useAgentTranslation } from '../i18n/index.js';
import { AIMarkdownLazyView, useMarkdownPlugins } from './plugins.js';

/** Code shown plain: without a highlighter, while it loads, or when it can't. */
const PlainCode = ({ code }: { code: string }) => (
  <pre className="str-agents__syntax-highlighter-pre">
    <code className="str-agents__syntax-highlighter-code">{code}</code>
  </pre>
);

/** A fenced code block: highlighted by a plugin's highlighter, drawn by a plugin's view of its language. */
export const CodeBlock = ({
  code,
  language,
}: {
  code: string;
  language: string | undefined;
}) => {
  const { codeBlocks, highlighter: Highlighter } = useMarkdownPlugins();
  const plain = <PlainCode code={code} />;
  // Code in no language goes to the highlighter as plain text, so it shows as code in one does.
  const shown = Highlighter ? (
    <AIMarkdownLazyView fallback={plain} resetKey={code}>
      <Highlighter code={code} language={language ?? 'text'} />
    </AIMarkdownLazyView>
  ) : (
    plain
  );
  if (!language) {
    return shown;
  }
  // The language is the agent's, in any case, such as `ChartJS`: one such as `constructor` must
  // not find what every object has.
  const key = Object.hasOwn(codeBlocks, language)
    ? language
    : language.toLowerCase();
  const View = Object.hasOwn(codeBlocks, key) ? codeBlocks[key] : undefined;
  return View ? <View data={code} fallback={shown} /> : shown;
};

// A fence's language is its info string's first word, such as `ts` of "```ts title=a.ts".
export const languageOf = (info: string | undefined) =>
  info?.trim().match(/^([\w-]+)/)?.[1];

// Whether what renders is inside a link, where an image can't become another one.
const InLinkContext = createContext(false);

// Links the agent wrote open beside the conversation, never in its place.
export const Link = ({
  children,
  href,
  title,
}: {
  children: ReactNode;
  href: string | undefined;
  title: string | undefined;
}) => (
  <a href={href} rel="noopener noreferrer" target="_blank" title={title}>
    <InLinkContext.Provider value={true}>{children}</InLinkContext.Provider>
  </a>
);

export const ImageUrlContext = createContext<AIUIMediaURL | undefined>(
  undefined,
);

export type AIMarkdownImageUrlProviderProps = {
  /**
   * The URL to load for an image's address, which is always https, or `null` to show the image
   * as a link. `aiUIPublicMediaURL` loads those on public hosts.
   */
  readonly imageUrl: AIUIMediaURL | undefined;
  readonly children?: ReactNode;
};

/**
 * Sets which images load in the agent's Markdown inside it: replies, thinking and the text of
 * the UI it writes. The counterpart of iOS's `aiMarkdownImageLoading`.
 *
 * ```tsx
 * <AIMarkdownImageUrlProvider imageUrl={(url) => (url.hostname === "images.example.com" ? url : null)}>
 *   <AgentSessionView state={state} />
 * </AIMarkdownImageUrlProvider>
 * ```
 */
export const AIMarkdownImageUrlProvider = ({
  children,
  imageUrl,
}: AIMarkdownImageUrlProviderProps) => (
  <ImageUrlContext.Provider value={imageUrl}>
    {children}
  </ImageUrlContext.Provider>
);

// The address to load an image from: only one served over https, and only as `imageUrl` decides.
const imageSourceOf = (
  src: string | undefined,
  imageUrl: AIUIMediaURL | undefined,
) => {
  if (!src || !imageUrl) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || !url.host) {
    return undefined;
  }
  const decided = imageUrl(url.href);
  return safeLinkUrl(
    decided === null || decided === undefined ? undefined : String(decided),
  );
};

const hostOf = (src: string | undefined) => {
  try {
    return src ? new URL(src).host : undefined;
  } catch {
    return undefined;
  }
};

/**
 * An image the agent wrote: loaded only where the app allows it, since loading one sends a
 * request to whatever address the model wrote. Else a link to it, opened only when the person
 * follows it, and plain words inside another link or for an address that is not a web one.
 */
export const Image = ({
  alt,
  src,
  title,
}: {
  alt: string;
  src: string | undefined;
  title: string | undefined;
}) => {
  const { t } = useAgentTranslation();
  const imageUrl = useContext(ImageUrlContext);
  const inLink = useContext(InLinkContext);
  const loaded = imageSourceOf(src, imageUrl);
  if (loaded) {
    return (
      <img
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        src={loaded}
        title={title}
      />
    );
  }
  const description = alt || hostOf(src) || '';
  const label = description
    ? t(
        'message.markdown.imageLink.accessibilityLabel',
        'Image: {{ description }}',
        {
          description,
        },
      )
    : t('message.attachment.image.label', 'Image');
  const href = safeLinkUrl(src);
  if (!href || inLink) {
    return <span>{label}</span>;
  }
  return (
    <a href={href} rel="noopener noreferrer" target="_blank" title={title}>
      {label}
    </a>
  );
};
