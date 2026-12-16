import type { ReactA2uiComponentProps } from '@a2ui/react';
import { followUpPlaceOf } from '@stream-io/stream-agents/react/a2ui';
import { cx } from '../../internal/utils.js';
import { UIButton } from '../controls.js';
import {
  A2UILabelContext,
  type Checked,
  usePart,
  type Weighted,
} from './shared.js';

type ButtonProps = Checked &
  Weighted & {
    action?: unknown;
    child?: unknown;
    variant?: unknown;
  };

/**
 * A2UI's Button as Stream's: primary for the main call to action, and borderless as a ghost
 * button in the accent colour, which the spec means to read as a link, as it does on iOS.
 */
export const A2UIButton = ({
  accessibilityRef,
  buildChild,
  context,
  props,
}: ReactA2uiComponentProps<ButtonProps>) => {
  const {
    part: { ref, ...part },
    scope,
  } = usePart(props, accessibilityRef);
  const isDisabled = props.isValid === false;
  const followUp =
    props.variant === 'borderless' ? followUpPlaceOf(context) : undefined;
  const look =
    props.variant === 'primary'
      ? ({ appearance: 'solid', variant: 'primary' } as const)
      : props.variant === 'borderless'
        ? ({ appearance: 'ghost', variant: 'primary' } as const)
        : ({ appearance: 'outline', variant: 'secondary' } as const);
  return (
    <UIButton
      {...look}
      {...part}
      className={cx(
        'str-agents__a2ui-button',
        `str-agents__a2ui-button--${
          props.variant === 'primary' || props.variant === 'borderless'
            ? props.variant
            : 'default'
        }`,
        followUp && 'str-agents__a2ui-button--follow-up',
        followUp === 'after' && 'str-agents__a2ui-button--follow-up-after',
        part.className,
      )}
      disabled={isDisabled}
      elementRef={ref}
      onClick={() => {
        if (!isDisabled && typeof props.action === 'function') props.action();
      }}
      size="md"
    >
      <A2UILabelContext.Provider value>
        {scope(
          typeof props.child === 'string' ? buildChild(props.child) : null,
        )}
      </A2UILabelContext.Provider>
    </UIButton>
  );
};
