import { interpolate } from 'react-native-reanimated';

import { mix } from '../../internal/motion';

export const CARD_WIDTH = 168;

export const CARD_HEIGHT = 256;

/** The most cards a stack shows. */
export const MAX_CARDS = 3;

/** Where a card sits from the front one, in points, and how it is turned, in degrees. */
type Slot = { readonly turn: number; readonly x: number };

type StackLayout = {
  /** The front card's corner in the stack. */
  readonly front: { readonly start: number; readonly top: number };
  readonly height: number;
  /** From the front card to the one furthest back. */
  readonly slots: readonly [Slot, ...Slot[]];
  readonly width: number;
};

const PAIR: StackLayout = {
  front: { start: 0, top: 8 },
  height: 272,
  slots: [
    { turn: 0, x: 0 },
    { turn: 5, x: 16 },
  ],
  width: 195,
};

const SEVERAL: StackLayout = {
  front: { start: 16, top: 6 },
  height: 268,
  slots: [
    { turn: 0, x: 0 },
    { turn: 3, x: 8 },
    { turn: -3, x: -8 },
  ],
  width: 200,
};

export const layoutOf = (count: number) => (count === 2 ? PAIR : SEVERAL);

/**
 * The photo a card holds. Past the last photo come the ones just swiped away, which show behind it,
 * so the stack keeps its cards to its end without going round.
 */
export const photoAt = (card: number, count: number) =>
  card < count ? card : card - Math.min(count, MAX_CARDS);

/** How far the front card is on its way out, and how it is turned and lifted by then. */
const OUT = [0, 0.16, 1];
const OUT_TURN = [0, 8, 14];
const OUT_LIFT = [0, 5, 10];

/** Where a card is and how it shows, `depth` cards behind the front of the stack; below 0, on its way out. */
export const placeOf = (
  depth: number,
  slots: StackLayout['slots'],
  reduceMotion: boolean,
) => {
  'worklet';
  if (depth <= 0) {
    if (reduceMotion) return { opacity: 1 + depth, turn: 0, x: 0, y: 0 };
    const out = Math.abs(depth);
    return {
      opacity: interpolate(out, [0.5, 1], [1, 0], 'clamp'),
      turn: -interpolate(out, OUT, OUT_TURN, 'clamp'),
      x: depth * CARD_WIDTH,
      y: -interpolate(out, OUT, OUT_LIFT, 'clamp'),
    };
  }
  const last = slots.length - 1;
  const ahead = Math.ceil(depth) - 1;
  const way = depth - ahead;
  const to = slots[Math.min(ahead, last)] ?? slots[0];
  const from = slots[Math.min(ahead + 1, last)] ?? slots[0];
  if (reduceMotion) {
    const settled = way === 1 && ahead < last;
    return {
      opacity: settled || ahead === 0 ? 1 : 1 - way,
      turn: settled ? from.turn : to.turn,
      x: settled ? from.x : to.x,
      y: 0,
    };
  }
  return {
    opacity: ahead >= last ? 1 - way : 1,
    turn: mix(way, to.turn, from.turn),
    x: mix(way, to.x, from.x),
    y: 0,
  };
};
