import { createContext, type CSSProperties, useContext } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import {
  a2uiAccessibilityOf,
  A2UIEngineContext,
} from '@stream-io/stream-agents/react/a2ui';

import { useAIUIEntrance } from '../../generative-ui/AIUIEntrance.js';
import type { WebA2UIEngine } from '../A2UIRenderer.js';
import { UIFieldError } from '../controls.js';

/** The engine of the surfaces below, as this package draws them. */
export const useWebA2UIEngine = () =>
  useContext(A2UIEngineContext) as WebA2UIEngine | undefined;

// Whether a Text is the label of a Button, where it shows as words rather than as Markdown.
export const A2UILabelContext = createContext(false);

export type Weighted = { accessibility?: unknown; weight?: unknown };

// A part's flex weight in its Row or Column, as the A2UI elements apply theirs.
const weightOf = ({ weight }: Weighted): CSSProperties | undefined =>
  typeof weight === 'number' ? { flex: weight } : undefined;

type Accessibility = {
  'aria-description'?: string;
  'aria-label'?: string;
};

/** Where `@a2ui/react` puts what names a part: the element it hands this to. */
export type AccessibilityRef =
  ReactA2uiComponentProps<unknown>['accessibilityRef'];

// What the agent tells assistive technology about a part, with its `accessibility`, as the A2UI
// elements tell it: what to call it and what more to say about it. Whether to announce its
// changes, and whether to leave it out, `@a2ui/react` sets on the element it hosts the part in.
export const accessibilityOf = ({ accessibility }: Weighted): Accessibility => {
  const { description, label } = a2uiAccessibilityOf(accessibility);
  return {
    ...(label ? { 'aria-label': label } : {}),
    ...(description ? { 'aria-description': description } : {}),
  };
};

// A part that comes in when it shows, carrying its weight and what the agent tells assistive
// technology about it: the props of its element, and the scope of what shows with it. Its
// element takes `accessibilityRef`, so `@a2ui/react` names it there and not on its host again.
export const usePart = (
  props: Weighted,
  accessibilityRef?: AccessibilityRef,
) => {
  const { props: entrance, scope } = useAIUIEntrance();
  return {
    part: {
      ...entrance,
      ...accessibilityOf(props),
      ref: accessibilityRef,
      style: { ...entrance.style, ...weightOf(props) },
    },
    scope,
  };
};

export type Checked = { isValid?: unknown; validationErrors?: unknown };

// What a part's checks found, under it.
export const Problems = ({ errors, id }: { errors: string[]; id: string }) =>
  errors.length ? (
    <UIFieldError
      className="str-agents__a2ui-problems"
      id={id}
      role="alert"
      text={errors.join(' ')}
    />
  ) : null;

// The agent names an icon, so a name such as `constructor` must not find what every object has.
export const ownOf = <T,>(
  record: Readonly<Record<string, T>> | undefined,
  name: string,
): T | undefined =>
  record && Object.hasOwn(record, name) ? record[name] : undefined;
