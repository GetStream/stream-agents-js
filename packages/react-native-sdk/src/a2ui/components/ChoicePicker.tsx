import {
  Pressable,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
} from 'react-native';
import {
  choiceOptionsOf,
  errorsOf,
  textOf,
  useReplyState,
} from '@stream-io/stream-agents/react/a2ui';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import {
  FieldLabel,
  Mark,
  Problems,
  setterOf,
  sharedStyles,
  stringsOf,
  tint,
  useA2UITheme,
  usePalette,
} from './shared';

export const ChoicePicker = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const { t } = useAgentTranslation();
  const palette = usePalette();
  const [filter, setFilter] = useReplyState('');
  const single = textOf(props.variant) !== 'multipleSelection';
  const chips = textOf(props.displayStyle) === 'chips';
  const chosen = stringsOf(props.value);
  const setValue = setterOf(props, 'value');
  const options = choiceOptionsOf(props.options).filter(
    ({ label }) =>
      !filter || label.toLowerCase().includes(filter.toLowerCase()),
  );
  const toggle = (value: string) => {
    if (!setValue) return;
    if (single) setValue(chosen.includes(value) ? [] : [value]);
    else
      setValue(
        chosen.includes(value)
          ? chosen.filter((item) => item !== value)
          : [...chosen, value],
      );
  };
  return (
    <View style={sharedStyles.field}>
      <FieldLabel text={textOf(props.label)} />
      {props.filterable === true ? (
        <TextInput
          onChangeText={setFilter}
          placeholder={t('common.search.label', 'Search')}
          placeholderTextColor={palette.secondaryText}
          style={[
            sharedStyles.input,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              color: palette.text,
            },
            theme.input,
          ]}
          value={filter}
        />
      ) : null}
      <View style={chips ? styles.chips : sharedStyles.flex}>
        {options.map(({ label, value }) => {
          const isChosen = chosen.includes(value);
          return chips ? (
            <Pressable
              accessibilityRole={single ? 'radio' : 'checkbox'}
              accessibilityState={{ checked: isChosen }}
              key={value}
              onPress={() => toggle(value)}
              style={[
                sharedStyles.capsule,
                styles.chip,
                {
                  backgroundColor: isChosen
                    ? tint(palette.accent, 0.18)
                    : palette.surface,
                  borderColor: isChosen ? palette.accent : palette.border,
                },
                theme.chip,
              ]}
            >
              <NativeText
                style={[
                  sharedStyles.capsuleText,
                  { color: isChosen ? palette.accent : palette.text },
                  theme.chipText,
                ]}
              >
                {label}
              </NativeText>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole={single ? 'radio' : 'checkbox'}
              accessibilityState={{ checked: isChosen }}
              key={value}
              onPress={() => toggle(value)}
              style={sharedStyles.choice}
            >
              <Mark checked={isChosen} round={single} />
              <NativeText
                style={[sharedStyles.choiceText, { color: palette.text }]}
              >
                {label}
              </NativeText>
            </Pressable>
          );
        })}
      </View>
      <Problems errors={errorsOf(props)} />
    </View>
  );
};

const styles = StyleSheet.create({
  chip: { borderWidth: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: primitives.spacingXs },
});
