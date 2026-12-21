import {
  aiUIMediaSource as aiUIMediaSourceText,
  type AIUIMediaURL,
  isPublicWebURL,
} from '@stream-io/stream-agents/react';

// The same as React Native's: each link is given as its text.
export { type AIUIMediaURL, isPublicWebURL };

// The page's own site, which a link may leave out of its address.
const pageAddress = () =>
  typeof window === 'undefined' ? undefined : window.location.href;

/**
 * The media a reply's UI loads by default: public web links, and links to the page's own
 * site. Others, such as `data:` URLs or addresses on the person's network, don't load.
 */
export const aiUIPublicMediaURL: AIUIMediaURL = (url) => {
  if (isPublicWebURL(url)) {
    return url;
  }
  try {
    return typeof window !== 'undefined' &&
      new URL(url).origin === window.location.origin
      ? url
      : null;
  } catch {
    return null;
  }
};

/**
 * The address to load for a link the agent wrote, as `mediaURL` decides it, or `undefined` not
 * to load anything. Renderers call it before they draw an image, video or sound. A link is read
 * against the page's address, so one to the page's own site may leave out its origin:
 * `mediaURL` is given the whole address.
 */
export const aiUIMediaSource = (
  value: unknown,
  mediaURL: AIUIMediaURL = aiUIPublicMediaURL,
): string | undefined =>
  aiUIMediaSourceText(value, (link) => {
    let address: string;
    try {
      address = new URL(link, pageAddress()).href;
    } catch {
      return undefined;
    }
    return mediaURL(address);
  });
