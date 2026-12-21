import { createDefaultTranslatorFunction } from '@stream-io/stream-agents/react';

import type { StreamTFunction } from '../src/index.js';

/** The `t` the views have without an `AgentTranslationProvider`: each call's own English. */
export const english = createDefaultTranslatorFunction() as StreamTFunction;
