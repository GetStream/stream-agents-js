import { isRecord } from '@stream-io/stream-agents/react';

import type { AIIcons } from '../icons';
import type { DeepPartial } from '../internal/types';
import { defaultAgentTheme, PALETTE_COLORED_PARTS } from './create';
import type { AgentTheme } from './types';

const mergeInto = (
  target: Record<string, unknown>,
  source: Record<string, unknown>,
) => {
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const current = target[key];
    target[key] =
      isRecord(value) && isRecord(current)
        ? mergeInto({ ...current }, value)
        : value;
  }
  return target;
};

/**
 * `theme`, else `defaultAgentTheme`, with `style` over it. The parts drawn in a palette color
 * follow it when `style` changes it, as for dark mode, unless `style` sets the part's own. Icons
 * are components, so they are carried over as they are rather than merged.
 */
export const mergeAgentTheme = (
  style: DeepPartial<AgentTheme> | undefined,
  theme: AgentTheme = defaultAgentTheme,
): AgentTheme => {
  const { icons: themeIcons, ...themeRest } = theme;
  const { icons: styleIcons, ...styleRest } = style ?? {};
  const merged = mergeInto(
    { ...themeRest },
    styleRest as Record<string, unknown>,
  ) as unknown as AgentTheme;
  const parts = styleRest as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const sections = merged as unknown as Record<string, Record<string, unknown>>;
  for (const [section, part, color] of PALETTE_COLORED_PARTS) {
    if (
      styleRest.colors?.[color] === undefined ||
      parts[section]?.[part] !== undefined
    )
      continue;
    sections[section] = { ...sections[section], [part]: merged.colors[color] };
  }
  if (themeIcons || styleIcons) {
    merged.icons = { ...themeIcons, ...styleIcons } as Partial<AIIcons>;
  }
  return merged;
};
