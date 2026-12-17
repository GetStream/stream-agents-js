import type { SharedValue } from 'react-native-reanimated';
import { primitives } from '../../internal/tokens';

export const COMPACT_HEIGHT = 72;

export const BORDER = 1;

export const ROW = COMPACT_HEIGHT - 2 * BORDER;

export const STACK_TOP = primitives.spacingSm;

export const SIDE = primitives.spacingMd;

export const GAP = primitives.spacingSm;

export const LIST_PADDING = primitives.spacingMd;

export const STACKED = [
  { drop: 0, inset: 0, opacity: 1 },
  { drop: 8, inset: 6, opacity: 0.75 },
  { drop: 16, inset: 12, opacity: 0.5 },
] as const;

export type Box = { x: number; y: number; width: number; height: number };

export type Motion = {
  readonly stack: SharedValue<Box>;
  readonly held: SharedValue<number>;
  readonly pickLift: SharedValue<number>;
  readonly cover: SharedValue<Box>;
  readonly heights: SharedValue<readonly number[]>;
  readonly scrollY: SharedValue<number>;
  readonly progress: SharedValue<number>;
  readonly pickProgress: SharedValue<number>;
  readonly pickedIndex: SharedValue<number>;
  readonly pickedHeight: SharedValue<number>;
  readonly others: SharedValue<number>;
  readonly othersStacked: SharedValue<boolean>;
};
