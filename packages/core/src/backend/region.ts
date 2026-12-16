import { ConfigurationError } from '../errors/index.js';
import {
  type BackendOptions,
  DEFAULT_URL,
  env,
  REGION_ENV,
  URL_ENV,
} from './options.js';

/**
 * The shape of a region name, such as us-east4 or europe-west4. Only the shape is checked:
 * which regions are served is the hosted router's to say, so offering another needs no
 * release of this SDK.
 */
const REGION = /^[a-z]+-[a-z]+[0-9]+$/;

const REGION_PREFIX = 'https://accelerate-';

const REGION_SUFFIX = '.gcp.stream-io-api.com';

/**
 * The hosted router held to one region: requests to it are served there and nowhere else,
 * even when that region is full or down.
 */
export function regionUrl(name: string): string {
  if (!REGION.test(name)) {
    throw new ConfigurationError(
      `${JSON.stringify(name)} is not a region, such as us-east4`,
    );
  }
  return REGION_PREFIX + name + REGION_SUFFIX;
}

/** Whether url is the hosted router, nearest or in some region, which is always behind the proxy. */
export function hosted(url: string): boolean {
  if (url === DEFAULT_URL) {
    return true;
  }
  if (!url.startsWith(REGION_PREFIX) || !url.endsWith(REGION_SUFFIX)) {
    return false;
  }
  return REGION.test(url.slice(REGION_PREFIX.length, -REGION_SUFFIX.length));
}

/**
 * The region each app was sent to by a 403 `wrong_region`, by API key, for as long as the
 * process runs: every client of the app on `DEFAULT_URL` goes there from then on.
 */
export const keptRegions = new Map<string, string>();

/**
 * The region a refusal names in `Stream-Region-URL`, when it is exactly a URL `regionUrl` makes,
 * and otherwise undefined: the request sent there carries the app's token.
 *
 * @internal
 */
export function regionNamedBy(response: Response): string | undefined {
  const named = response.headers.get('Stream-Region-URL');
  return named && named !== DEFAULT_URL && hosted(named) ? named : undefined;
}

/**
 * Where the options say the router is: a URL passed in, then a region passed in, then the
 * same two from the environment, then the hosted router.
 */
export function routerUrl(options: BackendOptions): string {
  if (options.url && options.region) {
    throw new ConfigurationError('pass a url or a region, not both');
  }
  if (options.url) {
    return options.url;
  }
  if (options.region) {
    return regionUrl(options.region);
  }
  const url = env(URL_ENV);
  if (url) {
    return url;
  }
  const region = env(REGION_ENV);
  return region ? regionUrl(region) : DEFAULT_URL;
}
