/** How long the cards not picked take to fade before the picked one is asked. */
export const CHOSEN_FADE_MS = 200;

/** How long a card of the list takes to rise into place, and the wait between two cards. */
export const FAN_MS = 380;

export const FAN_STAGGER_MS = 40;

/** The room the open list leaves above itself, in pixels, so it never reaches the top bar. */
export const LIST_TOP_GAP = 16;

/** How far a scroll takes the whole fly-out of the cards, in pixels: a wheel notch is about 100. */
export const SCROLL_FLY_DISTANCE = 240;

/** How far back a scroll has to take the fly-out, as a share, for the cards to land on the stack. */
export const SCROLL_COMMIT = 1 / 3;

/** How long the wheel stays still before a scroll counts as let go. */
export const SCROLL_IDLE_MS = 140;

/**
 * As long after a single wheel event, or flying out: shorter, so a notch of a mouse wheel plays on
 * at once. A trackpad's events come a frame or two apart.
 */
export const SCROLL_NOTCH_IDLE_MS = 60;

/** How closely the cards follow the scroll: the time constant of their catching up, in ms. */
export const SCROLL_FOLLOW_MS = 80;
