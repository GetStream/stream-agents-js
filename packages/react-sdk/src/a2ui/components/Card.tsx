import type { ReactA2uiComponentProps } from '@a2ui/react';
import { cx } from '../../internal/utils.js';
import { usePart, type Weighted } from './shared.js';

type CardProps = Weighted & { child?: unknown };

/** A2UI's Card: a box of its own in the reply, as Stream's cards are. */
export const A2UICard = ({
  accessibilityRef,
  buildChild,
  props,
}: ReactA2uiComponentProps<CardProps>) => {
  const { part, scope } = usePart(props, accessibilityRef);
  return (
    <div
      {...part}
      className={cx('str-agents__a2ui-card', part.className)}
      role={part['aria-label'] ? 'group' : undefined}
    >
      {scope(typeof props.child === 'string' ? buildChild(props.child) : null)}
    </div>
  );
};
