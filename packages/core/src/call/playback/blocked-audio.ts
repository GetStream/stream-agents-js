// Ported from stream-video-js@beec92140 packages/client/src/helpers/BlockedAudioTracker.ts
// The rxjs subject is a `StateStore` here: `blocked` is `autoplayBlocked$` as one value.
import { StateStore } from '@stream-io/state-store';

import { USER_GESTURE_EVENTS } from '../internal/browsers.js';
import { callLogger } from '../internal/logger.js';
import { timeboxed } from '../internal/utils.js';
import type { PlaybackTracer as Tracer } from './tracer.js';

type BlockedAudioElement = {
  element: HTMLMediaElement;
  sessionId?: string | undefined;
  resume?: (() => Promise<void>) | undefined;
};

/**
 * Tracks the remote audio elements that the browser's autoplay policy has blocked.
 */
export class BlockedAudioTracker {
  private logger = callLogger('BlockedAudioTracker');
  private tracer: Tracer;

  private readonly elements = new StateStore<{
    readonly elements: readonly BlockedAudioElement[];
  }>({ elements: [] });

  /**
   * `isBlocked` (`autoplayBlocked$`): whether the browser's autoplay policy is blocking audio
   * playback, `true` while at least one audio element is blocked. Use {@link resumeAudio} within
   * a user gesture to unblock; any click, tap or key press on the page unblocks it as well.
   *
   * `sessionIds` (`blockedSessionIds$`): the participants whose audio element is blocked, each
   * once, in the order they were blocked.
   */
  readonly blocked = new StateStore<{
    readonly isBlocked: boolean;
    readonly sessionIds: readonly string[];
  }>({ isBlocked: false, sessionIds: [] });

  constructor(tracer: Tracer) {
    this.tracer = tracer;
    this.elements.subscribe(({ elements }) => {
      const isBlocked = elements.length > 0;
      const sessionIds: string[] = [];
      elements.forEach(({ sessionId }) => {
        if (sessionId && !sessionIds.includes(sessionId)) {
          sessionIds.push(sessionId);
        }
      });
      const current = this.blocked.getLatestValue();
      const sameIds =
        current.sessionIds.length === sessionIds.length &&
        current.sessionIds.every((id, i) => id === sessionIds[i]);
      if (current.isBlocked !== isBlocked || !sameIds) {
        this.blocked.next({
          isBlocked,
          sessionIds: sameIds ? current.sessionIds : sessionIds,
        });
      }
    });
    this.blocked.subscribeWithSelector(
      ({ isBlocked }) => ({ isBlocked }),
      ({ isBlocked }) => this.toggleResumeOnGesture(isBlocked),
    );
  }

  /**
   * While audio is blocked, any user gesture on the page resumes it. WebKit keeps an element
   * whose play() was rejected restricted until it is played from within a gesture, even after
   * the page had interactions.
   */
  private toggleResumeOnGesture = (blocked: boolean) => {
    if (typeof document === 'undefined') return;
    for (const type of USER_GESTURE_EVENTS) {
      if (blocked) {
        document.addEventListener(type, this.resumeOnGesture, true);
      } else {
        document.removeEventListener(type, this.resumeOnGesture, true);
      }
    }
  };

  private resumeOnGesture = () => {
    this.resumeAudio().catch((err: unknown) => {
      this.logger.warn(`Can't resume audio on user gesture`, err);
    });
  };

  private update = (
    change: (
      elements: readonly BlockedAudioElement[],
    ) => readonly BlockedAudioElement[],
  ) => {
    const { elements } = this.elements.getLatestValue();
    const next = change(elements);
    if (next !== elements) this.elements.next({ elements: next });
  };

  /**
   * Registers a media element as blocked by the browser's autoplay policy.
   *
   * @param audioElement the audio element.
   * @param blocked whether the element is blocked.
   * @param sessionId the session id of the participant the element plays.
   * @param resume starts the audio from a user gesture when it doesn't play through the element
   * itself (e.g. Web Audio). Defaults to `element.play()`.
   */
  markBlocked = (
    audioElement: HTMLMediaElement,
    blocked: boolean,
    sessionId?: string,
    resume?: () => Promise<void>,
  ) => {
    this.update((elements) => {
      if (!blocked) {
        return elements.some(({ element }) => element === audioElement)
          ? elements.filter(({ element }) => element !== audioElement)
          : elements;
      }

      const existing = elements.find(({ element }) => element === audioElement);
      if (existing) {
        return elements.map((entry) =>
          entry.element === audioElement
            ? {
                element: audioElement,
                sessionId: sessionId ?? entry.sessionId,
                resume: resume ?? entry.resume,
              }
            : entry,
        );
      }

      return [...elements, { element: audioElement, sessionId, resume }];
    });
  };

  /** Clears all tracked elements. The tracker stays usable afterwards. */
  reset = () => {
    this.update((elements) => (elements.length > 0 ? [] : elements));
  };

  /** Whether the given audio element is flagged as blocked by the autoplay policy. */
  isBlocked = (audioElement: HTMLMediaElement): boolean =>
    this.elements
      .getLatestValue()
      .elements.some(({ element }) => element === audioElement);

  /**
   * Plays all media elements blocked by the browser's autoplay policy. Must be called from
   * within a user gesture (e.g., click handler).
   *
   * stream-video-js replaces the list with what was left of it once every element answered;
   * here only the elements that resumed are taken out of the list as it is then, so an element
   * blocked meanwhile stays blocked.
   */
  resumeAudio = async () => {
    this.tracer.trace('resumeAudio', null);
    const resumed = new Set<HTMLMediaElement>();
    await Promise.all(
      this.elements
        .getLatestValue()
        .elements.map(async ({ element, resume }) => {
          try {
            if (resume) {
              await timeboxed([resume()], 2000);
            } else if (element.srcObject) {
              await timeboxed([element.play()], 2000);
              if (element.srcObject && element.paused && !element.ended) return;
            }
            resumed.add(element);
          } catch (err) {
            this.logger.warn(`Can't resume audio for element`, element, err);
          }
        }),
    );
    this.update((elements) =>
      elements.some(({ element }) => resumed.has(element))
        ? elements.filter(({ element }) => !resumed.has(element))
        : elements,
    );
  };
}
