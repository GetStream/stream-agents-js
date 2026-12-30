import { createContext } from 'react';

/**
 * Tells the list how tall the content of its last row is, for a row that keeps more height than
 * its content takes. The room it keeps then doesn't count as content still to scroll to.
 */
export const EndContentContext = createContext<
  ((height: number) => void) | undefined
>(undefined);
