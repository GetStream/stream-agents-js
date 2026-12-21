import { Text as NativeText, Pressable, View } from 'react-native';
import { errorsOf, textOf } from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';
import { Mark, Problems, setterOf, sharedStyles, usePalette } from './shared';

export const CheckBox = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const checked = props.value === true;
  const setValue = setterOf(props, 'value');
  const errors = errorsOf(props);
  return (
    <View style={sharedStyles.field}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: !setValue }}
        disabled={!setValue}
        onPress={() => setValue?.(!checked)}
        style={sharedStyles.choice}
      >
        <Mark checked={checked} />
        <NativeText style={[sharedStyles.choiceText, { color: palette.text }]}>
          {textOf(props.label)}
        </NativeText>
      </Pressable>
      <Problems errors={errors} />
    </View>
  );
};
