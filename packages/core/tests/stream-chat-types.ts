import type { StreamChat as StreamChat10 } from 'stream-chat';
import type { StreamChat as StreamChat9 } from 'stream-chat-v9';

import type { ChatClient } from '../src/stream/types.js';

// `client.use({ chat })` takes a `ChatClient`, which names neither major so that this package's
// types import neither. Each major the peer range names has to fit it: a change in either that
// breaks what this package reads of it fails the build here.
export const fitsStreamChat10 = (client: StreamChat10): ChatClient => client;
export const fitsStreamChat9 = (client: StreamChat9): ChatClient => client;
