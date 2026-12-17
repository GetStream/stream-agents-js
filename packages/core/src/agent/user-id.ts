import { trimEnd, trimStart } from '../internal/trim.js';

/** Turns a name into something a call can be joined under. */
export function userIdOf(name: string): string {
  const id = trimEnd(
    trimStart(name.toLowerCase().replace(/[^a-z0-9_-]/g, '-'), '-'),
    '-',
  );
  return id || 'vision-agent';
}
