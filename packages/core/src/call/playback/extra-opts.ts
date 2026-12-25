// Ported from stream-video-js@beec92140 packages/client/src/helpers/extraOpts.ts (getCallExtraOpts),
// the audio playback options only: `use_web_audio` and `play_silence`.
import {
  isChrome,
  isFirefox,
  isSafari,
  isWebKit,
} from '../internal/browsers.js';

/**
 * The audio playback part of `call.settings.extra_opts`: client tuning that Stream manages per
 * call type. Unset keeps the SDK's default. Each option can be overridden per browser with a
 * suffixed key next to it, e.g. `use_web_audio_safari` next to `use_web_audio`: a suffixed
 * value wins over the plain key, and a missing or `null` one falls back to it.
 *
 * @internal
 */
export type AudioExtraOpts = {
  /** Plays remote audio through the shared `AudioContext`, on WebKit only. Off by default. */
  readonly use_web_audio?: boolean | undefined;
  /** Keeps a silent element playing, on iOS only. On by default. */
  readonly play_silence?: boolean | undefined;
};

type BrowserSuffix = 'safari' | 'webkit' | 'firefox' | 'chrome';

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const asBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

/** The key suffix of this runtime, `undefined` when none applies (e.g. outside a browser). */
const getBrowserSuffix = (): BrowserSuffix | undefined => {
  if (isSafari()) return 'safari';
  if (isWebKit()) return 'webkit';
  if (isFirefox()) return 'firefox';
  if (isChrome()) return 'chrome';
  return undefined;
};

/**
 * Reads the audio options of `extra_opts` from the call settings. `extra_opts` is untyped on the
 * wire, so values of an unexpected type are dropped and the SDK default applies for them.
 *
 * @internal
 */
export const getAudioExtraOpts = (
  settings: { readonly extra_opts?: unknown } | undefined,
): AudioExtraOpts => {
  const audio = asRecord(asRecord(settings?.extra_opts)?.['audio']);
  if (!audio) return {};
  const suffix = getBrowserSuffix();
  const read = (key: string) =>
    (suffix ? audio[`${key}_${suffix}`] : undefined) ?? audio[key];
  return {
    use_web_audio: asBoolean(read('use_web_audio')),
    play_silence: asBoolean(read('play_silence')),
  };
};
