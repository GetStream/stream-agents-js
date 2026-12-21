import type { PlatformDetails } from './media-platform.js';

/** The part of `navigator` the browser's details are read from. */
export type NavigatorDetails = {
  readonly userAgent: string;
  readonly userAgentData?: {
    getHighEntropyValues?(hints: string[]): Promise<{
      readonly platform?: string;
      readonly platformVersion?: string;
      readonly fullVersionList?: readonly {
        readonly brand: string;
        readonly version: string;
      }[];
    }>;
  };
};

// Ported from stream-video-js@beec92140 packages/client/src/helpers/client-details.ts (getClientDetails, browser branch)
/**
 * The browser this page runs in, for the SFU's `ClientDetails`: from the user-agent client hints
 * where the browser has them, which name the exotic Chromium browsers that call themselves
 * Chrome, and from the user-agent string otherwise. stream-video-js reads the string with
 * `ua-parser-js`; `fromUserAgent` reads the browsers a call runs in without it.
 */
export async function browserDetails(
  navigator: NavigatorDetails,
): Promise<PlatformDetails> {
  let hints:
    | Awaited<
        ReturnType<
          NonNullable<
            NonNullable<
              NavigatorDetails['userAgentData']
            >['getHighEntropyValues']
          >
        >
      >
    | undefined;
  if (navigator.userAgentData?.getHighEntropyValues) {
    try {
      hints = await navigator.userAgentData.getHighEntropyValues([
        'platform',
        'platformVersion',
        'fullVersionList',
      ]);
    } catch {
      // Left to the user-agent string.
    }
  }
  const parsed = fromUserAgent(navigator.userAgent);
  // Not the generic "Chromium", nor a GREASE brand such as "Not)A;Brand":
  // https://wicg.github.io/ua-client-hints/#create-arbitrary-brands-section
  const brand = hints?.fullVersionList?.find(
    (each) =>
      !each.brand.includes('Chromium') && !/[()\-./:;=?_]/.test(each.brand),
  );
  const version = brand?.version || parsed.browser.version;
  return {
    browser: {
      name: brand?.brand || parsed.browser.name || navigator.userAgent,
      version,
    },
    os: {
      name: hints?.platform || parsed.os.name,
      version: hints?.platformVersion || parsed.os.version,
      architecture: parsed.architecture,
    },
    device: { name: parsed.device, version: '' },
    webrtcVersion: version,
    webrtcAudioOnly: false,
  };
}

/** What a user-agent string says, as `ua-parser-js` names it, for the browsers a call runs in. */
export type ParsedUserAgent = {
  readonly browser: { readonly name: string; readonly version: string };
  readonly os: { readonly name: string; readonly version: string };
  readonly device: string;
  readonly architecture: string;
};

const BROWSERS: readonly [RegExp, string][] = [
  // Each before the Chrome it also names.
  [/\bEdg(?:e|A|iOS)?\/([\d.]+)/, 'Edge'],
  [/\b(?:OPR|OPT)\/([\d.]+)/, 'Opera'],
  [/\bSamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
  [/\bFxiOS\/([\d.]+)/, 'Mobile Firefox'],
  [/\bFirefox\/([\d.]+)/, 'Firefox'],
  [/\bCriOS\/([\d.]+)/, 'Mobile Chrome'],
  [/\bChrome\/([\d.]+).*\bMobile\b/, 'Mobile Chrome'],
  [/\bChrome\/([\d.]+)/, 'Chrome'],
  [/\bVersion\/([\d.]+).*\bMobile\/\S+ Safari\//, 'Mobile Safari'],
  [/\bVersion\/([\d.]+).*\bSafari\//, 'Safari'],
];

const WINDOWS: Readonly<Record<string, string>> = {
  '10.0': '10',
  '6.3': '8.1',
  '6.2': '8',
  '6.1': '7',
};

/** Reads `userAgent` for the browser, the OS, the device and the processor. */
export function fromUserAgent(userAgent: string): ParsedUserAgent {
  let browser = { name: '', version: '' };
  for (const [pattern, name] of BROWSERS) {
    const found = pattern.exec(userAgent);
    if (found) {
      browser = { name, version: found[1] ?? '' };
      break;
    }
  }

  let os = { name: '', version: '' };
  let device = '';
  const apple = /\((iPhone|iPad|iPod)\b[^)]*?\bOS ([\d_]+)/.exec(userAgent);
  const android = /\bAndroid ([\d.]+)(?:; ([^;)]+))?/.exec(userAgent);
  if (apple) {
    os = { name: 'iOS', version: apple[2]!.replace(/_/g, '.') };
    device = `Apple ${apple[1]} ${apple[1] === 'iPad' ? 'tablet' : 'mobile'}`;
  } else if (android) {
    os = { name: 'Android', version: android[1] ?? '' };
    const model = android[2]?.trim();
    const type = /\bMobile\b/.test(userAgent) ? 'mobile' : 'tablet';
    // A reduced user agent names the model as `K`, which is no model at all.
    device = model && model !== 'K' ? `${model} ${type}` : type;
  } else if (/\bWindows NT ([\d.]+)/.test(userAgent)) {
    const version = /\bWindows NT ([\d.]+)/.exec(userAgent)![1]!;
    os = { name: 'Windows', version: WINDOWS[version] ?? version };
  } else if (/\bCrOS\b/.test(userAgent)) {
    os = {
      name: 'Chrome OS',
      version: /\bCrOS \S+ ([\d.]+)/.exec(userAgent)?.[1] ?? '',
    };
  } else if (/\bMac OS X\b/.test(userAgent)) {
    os = {
      name: 'macOS',
      version: (/\bMac OS X ([\d_.]+)/.exec(userAgent)?.[1] ?? '').replace(
        /_/g,
        '.',
      ),
    };
  } else if (/\bLinux\b/.test(userAgent)) {
    os = { name: 'Linux', version: '' };
  }

  const architecture = /\b(?:x86_64|x64|Win64|WOW64|amd64)\b/i.test(userAgent)
    ? 'amd64'
    : /\b(?:arm64|aarch64)\b/i.test(userAgent)
      ? 'arm64'
      : /\barm/i.test(userAgent)
        ? 'arm'
        : /\b(?:i[3-6]86|x86)\b/i.test(userAgent)
          ? 'ia32'
          : '';

  return { browser, os, device, architecture };
}
