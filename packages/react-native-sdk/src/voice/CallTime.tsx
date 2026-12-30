import { useCallTime } from '@stream-io/stream-agents/react';
import type { ReactNode } from 'react';

/** Shows how long the call has lasted, as `00:42`. Only what it renders is rendered each second. */
export const CallTime = ({
  children,
  joinedAt,
}: {
  readonly children: (time: string) => ReactNode;
  /** `voice.state`'s `joinedAt`. */
  readonly joinedAt: number;
}) => <>{children(useCallTime(joinedAt))}</>;
