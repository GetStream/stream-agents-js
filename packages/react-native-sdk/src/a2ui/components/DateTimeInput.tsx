import { View } from 'react-native';
import { errorsOf, textOf } from '@stream-io/stream-agents/react/a2ui';

import { DateTimeInputView } from './date-time/DateTimeInputView';

import type { A2UIComponentProps } from './types';
import {
  FieldLabel,
  Problems,
  setterOf,
  sharedStyles,
  useA2UITheme,
  usePalette,
} from './shared';

// A2UI's DateTimeInput: the date, the time or both, picked in a sheet.
export const DateTimeInput = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const errors = errorsOf(props);
  const label = textOf(props.label);
  // Both are off unless the agent says, which would leave nothing to pick: then it is a date.
  const enableTime = props.enableTime === true;
  const enableDate = props.enableDate === true || !enableTime;
  return (
    <View style={sharedStyles.field}>
      <FieldLabel text={label} />
      <DateTimeInputView
        enableDate={enableDate}
        enableTime={enableTime}
        hasError={errors.length > 0}
        inputStyle={theme.input}
        label={label || undefined}
        max={typeof props.max === 'string' ? props.max : undefined}
        min={typeof props.min === 'string' ? props.min : undefined}
        onChange={setterOf(props, 'value')}
        palette={palette}
        value={textOf(props.value)}
      />
      <Problems errors={errors} />
    </View>
  );
};
