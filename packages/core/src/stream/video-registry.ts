import { ConfigurationError } from '../errors/index.js';
import type { VideoConstructor } from './types.js';

/**
 * The Stream Video class `@stream-io/stream-agents/video` registered on import.
 *
 * That entry point is what imports the optional peer, statically, so a bundler resolves it for
 * an app that asked and never sees it in one that did not.
 */
export const registered: {
  video?: VideoConstructor;
} = {};

/** Called by `@stream-io/stream-agents/video`. */
export function registerVideo(StreamVideoClient: VideoConstructor): void {
  registered.video = StreamVideoClient;
}

/** The class an entry point registered, or the error saying which one to import. */
export function installed<T>(
  existing: T | undefined,
  what: string,
  peer: string,
): T {
  if (!existing) {
    throw new ConfigurationError(
      `${what} needs ${peer}: install it with npm install ${peer}, then import ` +
        `"@stream-io/stream-agents/${what}" once, beside the import of this package`,
    );
  }
  return existing;
}
