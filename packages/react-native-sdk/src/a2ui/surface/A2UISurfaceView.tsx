import {
  type ComponentApi,
  NodeResolver,
  type SurfaceModel,
} from '@a2ui/web_core';
import { useSignalValue } from '@stream-io/stream-agents/react/a2ui';

import { A2UINode } from './A2UINode';

const resolvers = new WeakMap<
  SurfaceModel<ComponentApi>,
  NodeResolver<ComponentApi>
>();

const resolverOf = (surface: SurfaceModel<ComponentApi>) => {
  let resolver = resolvers.get(surface);
  if (!resolver) {
    resolver = new NodeResolver<ComponentApi>(surface, surface.defaultCatalog);
    resolvers.set(surface, resolver);
  }
  return resolver;
};

/** A surface of a reply: its tree of parts, from its root, as the agent writes them. */
export const A2UISurfaceView = ({
  surface,
}: {
  surface: SurfaceModel<ComponentApi>;
}) => {
  const root = useSignalValue(resolverOf(surface).rootNode);
  return root ? <A2UINode node={root} /> : null;
};
