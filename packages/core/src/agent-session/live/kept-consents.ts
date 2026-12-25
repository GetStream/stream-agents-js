import {
  type ConsentConfirmation,
  isConsentOf,
} from '../../session/consent.js';

/** How long the router holds a sign-in for its confirmation at most, in milliseconds. */
const HELD_MS = 10 * 60_000;

interface Kept {
  readonly confirmation: ConsentConfirmation;
  readonly until: number;
}

/**
 * The confirmations of sign-ins that came back and could not be confirmed yet: the router could
 * not take one, its session ended first, or the person had moved on to another conversation. The
 * launch page opens once only, so without them the person could not connect until the sign-in
 * expired. Each is kept in memory for as long as the router may hold its sign-in.
 */
class KeptConsents {
  private readonly kept = new Map<string, Kept>();
  private readonly listeners = new Set<() => void>();

  /** Keeps `confirmation`, and tells who follows when `isFree`: its conversation is not open. */
  keep(confirmation: ConsentConfirmation, isFree: boolean): void {
    this.kept.set(confirmation.authorizationId, {
      confirmation,
      until: Date.now() + HELD_MS,
    });
    if (isFree) {
      for (const listener of [...this.listeners]) {
        listener();
      }
    }
  }

  /** The confirmation of the sign-in at `launchUrl`, which is then no longer kept. */
  take(launchUrl: string): ConsentConfirmation | undefined {
    let taken: ConsentConfirmation | undefined;
    for (const [id, { confirmation, until }] of this.kept) {
      if (until <= Date.now()) {
        this.kept.delete(id);
      } else if (isConsentOf(launchUrl, id)) {
        this.kept.delete(id);
        taken = confirmation;
      }
    }
    return taken;
  }

  /** Calls `listener` each time one is kept whose conversation is not open. */
  follow(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Shared by every conversation of the page or app, since one may be opened again in another state. */
export const keptConsents = new KeptConsents();
