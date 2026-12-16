import type { Frame } from './socket.js';

/** Reads a string field, or the empty string if it is absent or another type. */
export function text(frame: Frame, key: string): string {
  const value = frame[key];
  return typeof value === 'string' ? value : '';
}

/** Reads a numeric field, or zero if it is absent or another type. */
export function number(frame: Frame, key: string): number {
  const value = frame[key];
  return typeof value === 'number' ? value : 0;
}

/** Reads a boolean field, false if it is absent or another type. */
export function flag(frame: Frame, key: string): boolean {
  return frame[key] === true;
}

/** Reads a nested object, or undefined if it is absent or another type. */
export function nested(frame: Frame, key: string): Frame | undefined {
  const value = frame[key];
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Frame)
    : undefined;
}
