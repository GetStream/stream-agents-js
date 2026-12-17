import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import { ConfigurationError } from '../errors/index.js';

/**
 * Whether a file or folder in skills/, a skill folder, knowledge/ or simulations/ is left behind:
 * hidden ones such as .DS_Store, .git, a .env or an editor's lock file, and what running a
 * skill's scripts locally leaves, __pycache__ and node_modules.
 */
export function skipped(name: string): boolean {
  return (
    name.startsWith('.') || name === '__pycache__' || name === 'node_modules'
  );
}

/**
 * Whether an entry a walk found that is not a directory is a file to sync, refusing a symbolic
 * link that leads out of the agent directory `root`: what is synced is what the directory holds,
 * never a file elsewhere on the machine a link was left pointing at. A link to a directory is not
 * followed, so a link back up the tree cannot make a walk go round.
 */
export async function syncedFile(
  root: string,
  file: string,
  entry: { isSymbolicLink(): boolean },
): Promise<boolean> {
  if (!entry.isSymbolicLink()) {
    return true;
  }
  const target = await insideAgent(root, file);
  if (target === undefined) {
    throw new ConfigurationError(`${file} is a link to nothing`);
  }
  return !(await stat(target)).isDirectory();
}

/**
 * Refuses `path` when it resolves outside the agent directory `root`, as a `skills/` or
 * `knowledge/` that is itself a link would, taking every file under it along, and hands back
 * where it really is. A link that goes round in a loop leads nowhere inside it either. A path
 * that does not exist passes as undefined, for whoever reads it to say so.
 */
export async function insideAgent(
  root: string,
  path: string,
): Promise<string | undefined> {
  const target = await realpath(path).catch((cause: unknown) => {
    if (cause instanceof Error && 'code' in cause && cause.code === 'ELOOP') {
      throw new ConfigurationError(`${path} links outside the agent directory`);
    }
    return missing(cause);
  });
  if (target !== undefined && leaves(root, target)) {
    throw new ConfigurationError(`${path} links outside the agent directory`);
  }
  return target;
}

/**
 * Reads `path` from where it really is, once `insideAgent` has let it through; undefined when it
 * is not there.
 */
export async function readInside(
  root: string,
  path: string,
): Promise<string | undefined> {
  const target = await insideAgent(root, path);
  return target === undefined ? undefined : await readFile(target, 'utf8');
}

/** Whether `target` is outside `root`, both real paths. */
export function leaves(root: string, target: string): boolean {
  const inside = relative(root, target);
  return inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside);
}

export function missing(cause: unknown): undefined {
  if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
    return undefined;
  }
  throw cause;
}
