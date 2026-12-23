// Ported from stream-video-js@beec92140 packages/client/src/helpers/browsers.ts
// (isSafari, isWebKit, isIOS, isFirefox, isChrome, isAndroidChromium). Each is false where there
// is no browser, as on React Native, which has a `navigator` without a `userAgent` to match.

// Ported from stream-video-js@beec92140 packages/client/src/helpers/platforms.ts (isReactNative)
/** Whether the current runtime is React Native. */
export const isReactNative = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return navigator.product?.toLowerCase() === 'reactnative';
};

/** Whether the current browser is Safari. */
export const isSafari = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return /^((?!chrome|android).)*safari/i.test(navigator.userAgent || '');
};

/**
 * Whether the current runtime is a WebKit-engine browser: desktop Safari, iOS Safari, iOS
 * WKWebView hosts, and the Chromium- and Gecko-branded iOS browsers (`CriOS`, `EdgiOS`, `OPiOS`,
 * `FxiOS`), since Apple puts every iOS browser on WKWebView. Not desktop Chromium, which reuses
 * the `AppleWebKit/` token, nor Android.
 */
export const isWebKit = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (!/AppleWebKit\//.test(ua)) return false;
  // Desktop Chromium reuses the AppleWebKit/ token. The `Chrome/` and `Chromium/` markers are
  // only present on desktop Chromium builds (their iOS counterparts use `CriOS/` instead).
  // `Android` rules out the mobile Blink stack.
  return !/Chrome\/|Chromium\/|Android/.test(ua);
};

/** Whether the current runtime is iOS or iPadOS, in any browser or WebView. */
export const isIOS = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS requests desktop sites by default and reports itself as a Mac
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
};

/** Whether the current browser is Firefox. */
export const isFirefox = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent?.includes('Firefox') ?? false;
};

/** Whether the current browser is Chrome, or another Chromium. */
export const isChrome = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent?.includes('Chrome') ?? false;
};

/**
 * Whether the current runtime is a Chromium-based browser or WebView on Android (Chrome,
 * Samsung Internet, Edge, Android WebView, ...). They all share Chromium's Android audio stack.
 */
export const isAndroidChromium = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android/.test(ua) && /Chrome\//.test(ua);
};

// Ported from stream-video-js@beec92140 packages/client/src/helpers/userGestures.ts
/**
 * The DOM events treated as a user gesture: any of them lets the page start blocked media or
 * resume a suspended audio context.
 */
export const USER_GESTURE_EVENTS = ['click', 'touchend', 'keydown'] as const;
