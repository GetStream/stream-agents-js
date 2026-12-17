import { useContext } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import { textOf } from '@stream-io/stream-agents/react/a2ui';
import { aiUILinkOpener } from '../../generative-ui/AIUIHelpers.js';
import { cx } from '../../internal/utils.js';
import { AIMarkdown } from '../../markdown/AIMarkdown.js';
import {
  A2UILabelContext,
  type AccessibilityRef,
  usePart,
  useWebA2UIEngine,
  type Weighted,
} from './shared.js';

type TextProps = Weighted & { text?: unknown; variant?: unknown };

/**
 * A2UI's Text: Markdown rendered as replies' is, or a caption. Its links open the
 * way the host allows, since the agent writes them, rather than wherever they point. As a
 * Button's label it is the button's words.
 */
export const A2UIText = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<TextProps>) =>
  useContext(A2UILabelContext) ? (
    <span className="str-agents__a2ui-text str-agents__a2ui-text--label">
      {textOf(props.text)}
    </span>
  ) : (
    <A2UITextPart {...props} accessibilityRef={accessibilityRef} />
  );

// A Text that is a part of its own, coming in when it shows.
const A2UITextPart = ({
  accessibilityRef,
  ...props
}: TextProps & { accessibilityRef?: AccessibilityRef }) => {
  const engine = useWebA2UIEngine();
  const { part } = usePart(props, accessibilityRef);
  const text = textOf(props.text);
  const variant = typeof props.variant === 'string' ? props.variant : 'body';
  const classes = cx(
    'str-agents__a2ui-text',
    `str-agents__a2ui-text--${variant}`,
    part.className,
  );
  // A generic element can't be named, so a Text the agent names is a group.
  const role = part['aria-label'] ? 'group' : undefined;
  if (variant === 'caption') {
    return (
      <p {...part} className={classes} role={role}>
        {text}
      </p>
    );
  }
  const follow = aiUILinkOpener(engine?.host);
  return (
    <div
      {...part}
      className={classes}
      onAuxClickCapture={follow}
      onClickCapture={follow}
      role={role}
    >
      <AIMarkdown>{text}</AIMarkdown>
    </div>
  );
};
