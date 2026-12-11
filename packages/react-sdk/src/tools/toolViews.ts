import type { ComponentType } from 'react';

import type { ToolViewParams } from '../session/AgentSessionComponentFactory.js';

/** The views made for each store, by tool name. */
const made = new WeakMap<object, Map<string, ComponentType<ToolViewParams>>>();

/**
 * The `ToolViews` entry for `toolName` over `store`: the view `make` makes, made once per store
 * and name, so asking for it on each render doesn't remount it and lose what the person did in it.
 */
export const memoToolView = (
  store: object,
  toolName: string,
  make: () => ComponentType<ToolViewParams>,
): Record<string, ComponentType<ToolViewParams>> => {
  let views = made.get(store);
  if (!views) {
    views = new Map();
    made.set(store, views);
  }
  let View = views.get(toolName);
  if (!View) {
    View = make();
    views.set(toolName, View);
  }
  return { [toolName]: View };
};
