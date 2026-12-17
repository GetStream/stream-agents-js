/**
 * Written in by the build, `vite.config.ts`, from package.json. Undefined where the source runs
 * without it, as in the tests.
 */
declare const __SDK_VERSION__: string | undefined;

/** This SDK's release, the version npm published. */
export const VERSION: string =
  typeof __SDK_VERSION__ === 'string' ? __SDK_VERSION__ : '0.0.0-development';

export function runsOnNode(): boolean {
  return Boolean(
    (globalThis as { process?: { versions?: { node?: string } } }).process
      ?.versions?.node,
  );
}

/**
 * What every request says this SDK is: `X-Stream-Client` names the SDK, its release and where it
 * runs, in the shape stream-chat-js sends (`stream-chat-js-v<version>-<node|browser>`). The router
 * counts a client starting `stream-agents-` as the SDK's rather than the API's, and logs both
 * headers with the release that made the call.
 *
 * A browser sends `X-Stream-Client` alone. It names its own User-Agent, and both the router's
 * and the proxy's CORS lists allow `X-Stream-Client` and not `User-Agent`, so a page that set
 * one would have its requests refused at the preflight.
 */
export function clientHeaders(): Record<string, string> {
  return runsOnNode()
    ? {
        'X-Stream-Client': clientName(),
        'User-Agent': `stream-agents-js/${VERSION}`,
      }
    : { 'X-Stream-Client': clientName() };
}

/** The value of `X-Stream-Client`: see `clientHeaders`. */
export function clientName(): string {
  return `stream-agents-js-v${VERSION}-${runsOnNode() ? 'node' : 'browser'}`;
}
