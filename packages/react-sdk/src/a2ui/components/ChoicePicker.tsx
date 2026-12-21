import { useId, useState } from 'react';
import type { ReactA2uiComponentProps } from '@a2ui/react';
import {
  choiceOptionsOf,
  errorsOf,
  textOf,
} from '@stream-io/stream-agents/react/a2ui';
import { cx } from '../../internal/utils.js';
import { useAgentTranslation } from '../../i18n/index.js';
import { UIButton, UICheckbox, UITextInput } from '../controls.js';
import { type Checked, Problems, usePart, type Weighted } from './shared.js';

type ChoicePickerProps = Checked &
  Weighted & {
    displayStyle?: unknown;
    filterable?: unknown;
    label?: unknown;
    options?: unknown;
    setValue?: unknown;
    value?: unknown;
    variant?: unknown;
  };

/**
 * A2UI's ChoicePicker: Stream's check marks, or chips as Stream's buttons, choosing one option
 * or several. A filterable one has a search field above its options.
 */
export const A2UIChoicePicker = ({
  accessibilityRef,
  props,
}: ReactA2uiComponentProps<ChoicePickerProps>) => {
  const { t } = useAgentTranslation();
  const { part } = usePart(props, accessibilityRef);
  const id = useId();
  const [filter, setFilter] = useState('');
  const errors = errorsOf(props);
  const label = textOf(props.label);
  const isMultiple = props.variant === 'multipleSelection';
  const isChips = props.displayStyle === 'chips';
  const selected = Array.isArray(props.value)
    ? props.value.filter((value): value is string => typeof value === 'string')
    : typeof props.value === 'string'
      ? [props.value]
      : [];
  const toggle = (value: string) => {
    if (typeof props.setValue !== 'function') return;
    if (!isMultiple) props.setValue([value]);
    else if (selected.includes(value))
      props.setValue(selected.filter((chosen) => chosen !== value));
    else props.setValue([...selected, value]);
  };
  const needle = filter.trim().toLowerCase();
  const options = choiceOptionsOf(props.options).filter(
    (option) =>
      props.filterable !== true ||
      needle === '' ||
      option.label.toLowerCase().includes(needle),
  );
  return (
    <div
      {...part}
      aria-describedby={errors.length ? `${id}-problems` : undefined}
      aria-labelledby={label && !part['aria-label'] ? `${id}-label` : undefined}
      className={cx('str-agents__a2ui-choice-picker', part.className)}
      role={isMultiple || isChips ? 'group' : 'radiogroup'}
    >
      {label && (
        <div
          className="str-agents__a2ui-choice-picker__label"
          id={`${id}-label`}
        >
          {label}
        </div>
      )}
      {props.filterable === true && (
        <UITextInput
          aria-label={t('common.search.label', 'Search')}
          className="str-agents__a2ui-choice-picker__filter"
          onChange={(event) => setFilter(event.target.value)}
          placeholder={t('common.search.label', 'Search')}
          type="search"
          value={filter}
        />
      )}
      {isChips ? (
        <div className="str-agents__a2ui-choice-picker__chips">
          {options.map((option) => {
            const isSelected = selected.includes(option.value);
            return (
              <UIButton
                appearance="ghost"
                aria-pressed={isSelected}
                className={cx(
                  'str-agents__a2ui-chip',
                  isSelected && 'str-agents__a2ui-chip--selected',
                )}
                key={option.value}
                onClick={() => toggle(option.value)}
                size="sm"
                variant="secondary"
              >
                {option.label}
              </UIButton>
            );
          })}
        </div>
      ) : (
        <div className="str-agents__a2ui-choice-picker__options">
          {options.map((option) => {
            const isSelected = selected.includes(option.value);
            return (
              <label
                className="str-agents__a2ui-choice-picker__option"
                key={option.value}
              >
                <input
                  checked={isSelected}
                  className="str-agents__a2ui-choice-picker__input"
                  name={isMultiple ? undefined : id}
                  onChange={() => toggle(option.value)}
                  type={isMultiple ? 'checkbox' : 'radio'}
                  value={option.value}
                />
                <UICheckbox aria-hidden checked={isSelected} />
                <span>{option.label}</span>
              </label>
            );
          })}
        </div>
      )}
      <Problems errors={errors} id={`${id}-problems`} />
    </div>
  );
};
