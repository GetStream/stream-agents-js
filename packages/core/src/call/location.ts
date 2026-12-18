import { callLogger } from './internal/logger.js';

export const DEFAULT_LOCATION_HINT_URL = 'https://hint.stream-io-video.com/';

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/location.ts (getLocationHint)
/**
 * The nearest edge's code, such as `AMS`, from the CloudFront POP that answers a HEAD to the hint
 * URL; `ERR` when it can't be had.
 */
export const getLocationHint = async (
  hintUrl = DEFAULT_LOCATION_HINT_URL,
  timeout = 2000,
  maxAttempts = 3,
): Promise<string> => {
  const logger = callLogger('location-hint');

  let attempt = 0;
  let locationHint = 'ERR';
  do {
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), timeout);
    try {
      const response = await fetch(hintUrl, {
        method: 'HEAD',
        signal: abortController.signal,
      });
      const awsPop = response.headers.get('x-amz-cf-pop') || 'ERR';
      logger.debug(`Location header: ${awsPop}`);
      locationHint = awsPop.substring(0, 3); // AMS1-P2 -> AMS
    } catch (e) {
      logger.warn(`Failed to get location hint from ${hintUrl}`, e);
      locationHint = 'ERR';
    } finally {
      clearTimeout(timeoutId);
    }
  } while (locationHint === 'ERR' && ++attempt < maxAttempts);

  return locationHint;
};

// Ported from stream-video-js@87866c1d9 packages/client/src/coordinator/connection/client.ts (StreamClient.getLocationHint)
/** The location hint, asked once and asked again only while it failed. */
export class LocationHint {
  private hint: Promise<string> | undefined;
  private readonly hintUrl: string | undefined;
  private readonly timeout: number | undefined;

  constructor(hintUrl?: string, timeout?: number) {
    this.hintUrl = hintUrl;
    this.timeout = timeout;
  }

  get = async (): Promise<string> => {
    const hint = await this.hint;
    if (!hint || hint === 'ERR') {
      this.hint = getLocationHint(this.hintUrl, this.timeout);
      return this.hint;
    }
    return hint;
  };
}
