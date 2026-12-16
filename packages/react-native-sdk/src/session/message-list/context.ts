import type {
  AIThinkingClock,
  MessageListOffers,
} from '@stream-io/stream-agents/react';
import { createContext } from 'react';
import type { AIUIHost } from '../../generative-ui/AIUIHost';

// The tallest each row of the latest turn has been, by row key. The turn never shrinks while it is
// the latest: the room the list leaves under it to keep its question at the top follows a row that
// shrinks (a sign-in going, reasoning folding, the thinking going) only a frame later, and in that
// frame the question would be pulled down. Below a pinned turn there is room anyway, so it looks
// the same, and the room stays the list's, which the keyboard takes before it lifts anything.
// The person's own message is left free: something folding in it would leave a gap above the reply.
export type TurnFloor = {
  heights: Map<string, number>;
  turnKey: string | undefined;
};

// What every row reads, rather than each row's item carrying it: a row renders again only when
// its item is a new object, or when this changes.
export type ListContextValue = {
  readonly clock: AIThinkingClock;
  readonly offers: MessageListOffers;
  readonly showToolCalls: boolean;
  readonly turnFloor: TurnFloor;
  readonly ui: AIUIHost | undefined;
  /** Changes each time the host says what a reply shows changed, so the rows render again. */
  readonly uiVersion: number;
};

export const ListContext = createContext<ListContextValue | undefined>(
  undefined,
);
