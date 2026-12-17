import type { SessionConnectionState, ThinkingStatus } from './types.js';

export const IDLE: ThinkingStatus = Object.freeze({ kind: 'idle' });

export const STREAMING: ThinkingStatus = Object.freeze({ kind: 'streaming' });

export const READY: SessionConnectionState = Object.freeze({ kind: 'ready' });
