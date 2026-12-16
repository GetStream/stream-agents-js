import { createContext, type ReactNode, useContext, useMemo } from 'react';

import type { DeepPartial } from '../internal/types';
import { defaultAgentTheme } from './create';
import { mergeAgentTheme } from './merge';
import type { AgentTheme } from './types';

const AgentThemeContext = createContext<AgentTheme>(defaultAgentTheme);

export type AgentThemeProviderProps = {
  /** The parts of the theme to change, over the nearest provider's theme, else the default. */
  style?: DeepPartial<AgentTheme>;
  /** A whole theme to start from instead of the nearest provider's. */
  theme?: AgentTheme;
  children?: ReactNode;
};

/**
 * Changes how the views inside it look: the counterpart of `AIAppearance` in iOS's
 * `StreamAgentsCore`. Without one, the views use `defaultAgentTheme`.
 *
 * ```tsx
 * <AgentThemeProvider style={{ colors: { accentPrimary: '#7c3aed' } }}>
 *   <AgentSessionView state={state} />
 * </AgentThemeProvider>
 * ```
 */
export const AgentThemeProvider = ({
  children,
  style,
  theme,
}: AgentThemeProviderProps) => {
  const outer = useContext(AgentThemeContext);
  const merged = useMemo(
    () => mergeAgentTheme(style, theme ?? outer),
    [outer, style, theme],
  );
  return (
    <AgentThemeContext.Provider value={merged}>
      {children}
    </AgentThemeContext.Provider>
  );
};

/** The theme the views here use, for a view of the app's own beside them. */
export const useAgentTheme = (): AgentTheme => useContext(AgentThemeContext);
