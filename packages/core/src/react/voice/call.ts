import { useEffect, useState } from 'react';

import type { VoiceState } from '../../voice-call/state.js';

/** Hangs up. A tool still asking is declined first, so nothing runs that nobody allowed. */
export function hangUpCall(voice: VoiceState): void {
  const { pendingApproval } = voice.state.getLatestValue();
  if (pendingApproval && !pendingApproval.isSending) {
    voice.decideTool(pendingApproval.request.id, false);
  }
  voice.hangUp();
}

/**
 * Calls `onEnd` each time a call is over: hung up, left by the agent, or lost. Not for one that
 * could not be joined, whose screen says why and can try again. Returns what stops it.
 */
export function whenCallEnds(voice: VoiceState, onEnd: () => void): () => void {
  let wasActive = false;
  let wasJoined = false;
  return voice.state.subscribeWithSelector(
    ({ isActive, isCallJoined, phase }) => ({
      isActive,
      isCallJoined,
      isFailed: phase.kind === 'failed',
    }),
    ({ isActive, isCallJoined, isFailed }) => {
      const isOver = wasActive && !isActive && (wasJoined || !isFailed);
      wasActive = isActive;
      wasJoined = isActive && (isCallJoined || wasJoined);
      if (isOver) {
        onEnd();
      }
    },
  );
}

const two = (value: number) => String(value).padStart(2, '0');

/** How long a call lasted, as `04:32`, or `01:04:32` from one hour. */
export function callTimeOf(durationMs: number): string {
  const seconds = Math.floor(Math.max(durationMs, 0) / 1000);
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours > 0 ? `${two(hours)}:${rest}` : rest;
}

const since = (joinedAt: number | undefined) =>
  joinedAt === undefined ? 0 : Math.max(Date.now() - joinedAt, 0);

/**
 * How long the call has lasted, as `00:42`, each second. Use it in a component that shows little
 * else: only that is rendered each second. `joinedAt` is `voice.state`'s; undefined is `00:00`.
 */
export function useCallTime(joinedAt: number | undefined): string {
  const [elapsed, setElapsed] = useState(() => since(joinedAt));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const now = since(joinedAt);
      setElapsed(now);
      if (joinedAt !== undefined) {
        timer = setTimeout(tick, 1000 - (now % 1000));
      }
    };
    tick();
    return () => clearTimeout(timer);
  }, [joinedAt]);
  return callTimeOf(elapsed);
}
