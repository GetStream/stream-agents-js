import { type ReactNode, useEffect, useState } from 'react';

import { callTimeOf } from '../internal/callTime';

const since = (joinedAt: number) => Math.max(Date.now() - joinedAt, 0);

/** Shows how long the call has lasted, as `00:42`. Only what it renders is rendered each second. */
export const CallTime = ({
  children,
  joinedAt,
}: {
  readonly children: (time: string) => ReactNode;
  /** `voice.state`'s `joinedAt`. */
  readonly joinedAt: number;
}) => {
  const [elapsed, setElapsed] = useState(() => since(joinedAt));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const now = since(joinedAt);
      setElapsed(now);
      timer = setTimeout(tick, 1000 - (now % 1000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [joinedAt]);
  return <>{children(callTimeOf(elapsed))}</>;
};
