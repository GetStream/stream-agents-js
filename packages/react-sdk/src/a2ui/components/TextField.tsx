import { useId } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import {
  isRecord,
  useIsomorphicLayoutEffect,
} from '@stream-io/stream-agents/react';
import {
  errorsOf,
  keepSecretPath,
  textOf,
} from '@stream-io/stream-agents/react/a2ui';
import { cx } from '../../internal/utils.js';
import { UITextInput } from '../controls.js';
import { type Checked, Problems, usePart, type Weighted } from './shared.js';

type TextFieldProps = Checked &
  Weighted & {
    label?: unknown;
    placeholder?: unknown;
    setValue?: unknown;
    value?: unknown;
    variant?: unknown;
  };

/** A2UI's TextField as Stream's text input, or a text area for long text. */
export const A2UITextField = ({
  accessibilityRef,
  context,
  props,
}: ReactA2uiComponentProps<TextFieldProps>) => {
  // What names and describes the field goes on its input; the rest on the part.
  const {
    part: {
      'aria-description': description,
      'aria-label': name,
      ref: input,
      ...part
    },
  } = usePart(props, accessibilityRef);
  const named = { 'aria-description': description, 'aria-label': name };
  const id = useId();
  const problemsId = `${id}-problems`;
  const errors = errorsOf(props);
  const label = textOf(props.label);
  const placeholder = textOf(props.placeholder) || undefined;
  const value = textOf(props.value);
  const change = (next: string) => {
    if (typeof props.setValue === 'function') props.setValue(next);
  };
  // What an obscured field holds, such as a password, never reaches the agent: where it writes,
  // as it resolved here, such as in a list's row, is kept from it.
  const written: unknown = context.componentModel.properties.value;
  const secretPath =
    props.variant === 'obscured' &&
    isRecord(written) &&
    typeof written['@path'] === 'string'
      ? context.dataContext.resolvePath(written['@path'])
      : undefined;
  const { surface } = context.dataContext;
  useIsomorphicLayoutEffect(() => {
    if (secretPath && surface) keepSecretPath(surface, secretPath);
  }, [secretPath, surface]);
  const field =
    props.variant === 'longText' ? (
      <div
        className={cx(
          'str-agents__ui-text-input',
          errors.length > 0 && 'str-agents__ui-text-input--error',
        )}
      >
        {label && (
          <label className="str-agents__ui-text-input__label" htmlFor={id}>
            {label}
          </label>
        )}
        <div className="str-agents__ui-text-input__wrapper str-agents__ui-text-input__wrapper--outline">
          <div className="str-agents__ui-text-input__control-row">
            <textarea
              {...named}
              aria-describedby={errors.length ? problemsId : undefined}
              aria-invalid={errors.length > 0}
              className="str-agents__ui-text-input__input str-agents__a2ui-text-field__long"
              id={id}
              onChange={(event) => change(event.target.value)}
              placeholder={placeholder}
              ref={input}
              rows={3}
              value={value}
            />
          </div>
        </div>
      </div>
    ) : (
      <UITextInput
        {...named}
        aria-describedby={errors.length ? problemsId : undefined}
        error={errors.length > 0}
        id={id}
        inputRef={input}
        label={label || undefined}
        onChange={(event) => change(event.target.value)}
        placeholder={placeholder}
        type={
          props.variant === 'number'
            ? 'number'
            : props.variant === 'obscured'
              ? 'password'
              : 'text'
        }
        value={value}
      />
    );
  return (
    <div
      {...part}
      className={cx('str-agents__a2ui-text-field', part.className)}
    >
      {field}
      <Problems errors={errors} id={problemsId} />
    </div>
  );
};
