import type { ComponentPropsWithoutRef, ComponentType } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import { textOf } from '@stream-io/stream-agents/react/a2ui';
import {
  IconCamera,
  IconCheckmark,
  IconEdit,
  IconExclamationCircleFill,
  IconImage,
  IconInfo,
  IconMute,
  IconPlus,
  IconRefresh,
  IconSend,
  IconXmark,
} from '../../icons.js';
import { cx } from '../../internal/utils.js';
import { ownOf, usePart, useWebA2UIEngine, type Weighted } from './shared.js';

// The A2UI icons the package draws.
const STREAM_ICONS: Record<
  string,
  ComponentType<ComponentPropsWithoutRef<'svg'>>
> = {
  add: IconPlus,
  camera: IconCamera,
  check: IconCheckmark,
  close: IconXmark,
  edit: IconEdit,
  error: IconExclamationCircleFill,
  info: IconInfo,
  photo: IconImage,
  refresh: IconRefresh,
  send: IconSend,
  volumeMute: IconMute,
  volumeOff: IconMute,
};

// The names A2UI's own Icon gives these in the Material icon fonts.
const FONT_NAMES: Record<string, string> = {
  favoriteOff: 'favorite_border',
  play: 'play_arrow',
  rewind: 'fast_rewind',
  starOff: 'star_border',
};

const fontNameOf = (name: string) =>
  ownOf(FONT_NAMES, name) ??
  name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

// What a screen reader says for an icon, from its name: `shoppingCart` is "shopping cart".
const wordsOf = (name: string) =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

type IconProps = Weighted & { name?: unknown };

/**
 * A2UI's Icon: the app's own for its name, else the package's, else the icon font the app loads, if
 * it said which. An icon none of them draws takes its place but shows nothing, rather than its
 * name as words. An icon the agent draws as an SVG path shows as it.
 */
export const A2UIIcon = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<IconProps>) => {
  const engine = useWebA2UIEngine();
  const { part } = usePart(props, accessibilityRef);
  const classes = cx('str-agents__a2ui-icon', part.className);
  const { name } = props;
  if (typeof name === 'object' && name !== null && 'svgPath' in name) {
    const { svgPath } = name as { svgPath?: unknown };
    // A drawn icon says nothing unless the agent named it.
    const spoken = part['aria-label']
      ? { role: 'img' }
      : { 'aria-hidden': true };
    return (
      <svg
        {...part}
        {...spoken}
        className={classes}
        focusable={false}
        viewBox="0 0 24 24"
      >
        <path d={textOf(svgPath)} />
      </svg>
    );
  }
  const iconName = textOf(name);
  const Drawn: ComponentType<ComponentPropsWithoutRef<'svg'>> | undefined =
    ownOf(engine?.icons, iconName) ?? ownOf(STREAM_ICONS, iconName);
  // Called what the agent named it, else its name in words.
  const label = {
    'aria-label': part['aria-label'] ?? wordsOf(iconName),
    role: 'img',
  };
  if (Drawn) {
    return (
      <span {...part} {...label} className={classes}>
        <Drawn aria-hidden />
      </span>
    );
  }
  return (
    <span {...part} {...label} className={classes}>
      {engine?.iconFont && (
        <span
          aria-hidden
          className="str-agents__a2ui-icon__glyph"
          style={{ fontFamily: engine.iconFont }}
        >
          {fontNameOf(iconName)}
        </span>
      )}
    </span>
  );
};
