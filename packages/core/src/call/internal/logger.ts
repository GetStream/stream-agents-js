import { agentsLoggerSystem, type ScopedLogger } from '../../logger.js';

/**
 * A logger of the call client: stream-video-js's `videoLoggerSystem.getLogger(name, { tags })`.
 * The call client logs under `agents:stream`, the scope of the Stream clients the SDK builds,
 * with the stream-video-js logger's name as its first tag.
 */
export const callLogger = (name: string, tags: string[] = []): ScopedLogger =>
  agentsLoggerSystem.getLogger('agents:stream', { tags: [name, ...tags] });

export type { ScopedLogger };
