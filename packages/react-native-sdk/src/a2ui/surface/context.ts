import { createContext, useContext } from 'react';
import { A2UIEngineContext } from '@stream-io/stream-agents/react/a2ui';

import type { NativeA2UIEngine } from '../A2UIRenderer';

/** The engine of the surfaces below, as React Native draws them. */
export const useNativeA2UIEngine = () =>
  useContext(A2UIEngineContext) as NativeA2UIEngine | undefined;

/** The axis the parent of a part lays its children out on, which a part's weight grows along. */
export const A2UIAxisContext = createContext<'column' | 'row'>('column');

// Tells the part around a part that it shows.
export const A2UIPartShowsContext = createContext<(() => void) | undefined>(
  undefined,
);
