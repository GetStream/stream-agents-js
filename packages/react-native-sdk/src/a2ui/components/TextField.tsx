import { StyleSheet, TextInput, View } from 'react-native';
import { errorsOf, textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import {
  FieldLabel,
  Problems,
  setterOf,
  sharedStyles,
  useA2UITheme,
  usePalette,
} from './shared';

export const TextField = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const variant = textOf(props.variant);
  const setValue = setterOf(props, 'value');
  const errors = errorsOf(props);
  const label = textOf(props.label);
  return (
    <View style={sharedStyles.field}>
      <FieldLabel text={label} />
      <TextInput
        accessibilityLabel={label || undefined}
        editable={!!setValue}
        keyboardType={variant === 'number' ? 'decimal-pad' : 'default'}
        multiline={variant === 'longText'}
        onChangeText={(text) => setValue?.(text)}
        placeholder={textOf(props.placeholder) || undefined}
        placeholderTextColor={palette.secondaryText}
        secureTextEntry={variant === 'obscured'}
        style={[
          sharedStyles.input,
          variant === 'longText' && styles.longText,
          {
            backgroundColor: palette.surface,
            borderColor: errors.length ? palette.error : palette.border,
            color: palette.text,
          },
          theme.input,
        ]}
        value={textOf(props.value)}
      />
      <Problems errors={errors} />
    </View>
  );
};

const styles = StyleSheet.create({
  longText: { minHeight: 80, textAlignVertical: 'top' },
});
