import type { Schemas } from '../../client/client.js';

export interface GuestUserOptions {
  /** What to call them. Shown in chat and video, so "Guest" is the honest default. */
  name?: string;
  /** Anything of the caller's own to keep against them. */
  custom?: Record<string, unknown>;
  /**
   * Mint a new guest even if one is remembered here.
   *
   * For a "not me" button: the person at the keyboard is a different person, and reusing
   * the remembered guest would hand them the previous one's conversations.
   */
  fresh?: boolean;
}

/**
 * Somewhere to keep a guest between page loads.
 *
 * Narrow on purpose, so a caller can pass their own: a React Native app has no cookies and
 * no localStorage, and a server has neither and wants neither.
 */
export interface GuestStore {
  read(): string | undefined;
  write(value: string): void;
  clear(): void;
}

/** A guest as it was minted, which is the id and the token that proves it. */
export type Guest = Schemas['GuestUser'];
