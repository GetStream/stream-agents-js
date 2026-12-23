import type { SharedValue } from 'react-native-reanimated';
import { primitives } from '../../internal/tokens';

export const COMPACT_HEIGHT = 72;

export const BORDER = 1;

export const ROW = COMPACT_HEIGHT - 2 * BORDER;

export const STACK_TOP = primitives.spacingSm;

export const STACK_HEIGHT = STACK_TOP + COMPACT_HEIGHT + 20;

export const SIDE = primitives.spacingMd;

export const GAP = primitives.spacingSm;

export const LIST_PADDING = primitives.spacingMd;

/** How far below the top of the conversation the greeting rests over the list. */
export const GREETING_TOP = 40;

/** The room between the greeting and the starters. */
export const GREETING_GAP = primitives.spacingMd;

/** The room under the last card, above the composer. */
export const LIST_END = 56;

export const STACKED = [
  { drop: 0, inset: 0, opacity: 1 },
  { drop: 8, inset: 6, opacity: 0.75 },
  { drop: 16, inset: 12, opacity: 0.5 },
] as const;

export type Box = { x: number; y: number; width: number; height: number };

export type Motion = {
  readonly stack: SharedValue<Box>;
  readonly cover: SharedValue<Box>;
  readonly heights: SharedValue<readonly number[]>;
  readonly listTop: SharedValue<number>;
  readonly scrollY: SharedValue<number>;
  readonly progress: SharedValue<number>;
};
