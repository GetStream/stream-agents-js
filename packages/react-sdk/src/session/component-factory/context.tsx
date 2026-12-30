import { createContext, type ReactNode, useContext, useMemo } from 'react';

import type { AgentSessionComponentFactory } from './types.js';

// The slots the providers above were given, without the defaults. A view reads its own slots
// from here with its default view at hand, so no view imports the defaults, which import them.
const NO_OVERRIDES: Partial<AgentSessionComponentFactory> = Object.freeze({});

const ComponentFactoryContext =
  createContext<Partial<AgentSessionComponentFactory>>(NO_OVERRIDES);

/**
 * @internal The slots the nearest `AgentSessionView` or `MessageList` was given, over those of
 * the ones around it. A view takes its own and falls back to its default view:
 * `const { Attachment = AIMessageAttachmentView } = useComponentOverrides();`
 */
export const useComponentOverrides =
  (): Partial<AgentSessionComponentFactory> =>
    useContext(ComponentFactoryContext);

/** A slot's view that shows nothing: the default of the slots an app opts into. */
export const Nothing = () => null;

/** The default of `MessageEntry`: the message with nothing around it. */
export const PlainEntry = ({ children }: { children: ReactNode }) => children;

/** The default of `ToolViews`: no tool has a view of its own. */
export const NO_TOOL_VIEWS: AgentSessionComponentFactory['ToolViews'] =
  Object.freeze({});
/** Hands the views inside it `componentFactory`'s slots, over those of the factory above. */
export const ComponentFactoryProvider = ({
  children,
  componentFactory,
}: {
  children?: ReactNode;
  componentFactory: Partial<AgentSessionComponentFactory> | undefined;
}) => {
  const outer = useComponentOverrides();
  const merged = useMemo(
    () => (componentFactory ? { ...outer, ...componentFactory } : outer),
    [outer, componentFactory],
  );
  return (
    <ComponentFactoryContext.Provider value={merged}>
      {children}
    </ComponentFactoryContext.Provider>
  );
};
