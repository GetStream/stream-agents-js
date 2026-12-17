import { createContext } from 'react';
import type { OpenUIEngine } from './OpenUIRenderer.js';

type ReplyContextValue = {
  engine: OpenUIEngine;
  isStreaming: boolean;
  messageId: string;
};

export const OpenUIReplyContext = createContext<ReplyContextValue | undefined>(
  undefined,
);
