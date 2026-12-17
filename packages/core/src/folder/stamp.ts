import { lstat, readFile, writeFile } from 'node:fs/promises';

import type { SyncStamp } from '../agent/types.js';
import { missing } from './files.js';

/**
 * `.agent_sync`: the fingerprint a directory was last synced under, and when.
 *
 * Only a file of the directory's own: a link there would have a sync read a fingerprint from,
 * and write one over, whatever it points at. A link is read as no stamp and never written.
 */
export function stampAt(path: string): SyncStamp {
  const linked = async () =>
    (await lstat(path).catch(missing))?.isSymbolicLink() === true;
  return {
    async read() {
      if (await linked()) {
        return '';
      }
      const content = await readFile(path, 'utf8').catch(missing);
      let recorded: unknown;
      try {
        recorded = content === undefined ? undefined : JSON.parse(content);
      } catch {
        return '';
      }
      const hash =
        recorded && typeof recorded === 'object'
          ? (recorded as { hash?: unknown }).hash
          : '';
      return typeof hash === 'string' ? hash : '';
    },
    async write(hash) {
      // Not written through a link: the sync itself went through, and with no stamp the next
      // one is simply sent again.
      if (await linked()) {
        return;
      }
      const syncedAt = new Date().toISOString().replace(/\.\d+Z$/, '+00:00');
      await writeFile(
        path,
        `${JSON.stringify({ hash, synced_at: syncedAt })}\n`,
      );
    },
  };
}
