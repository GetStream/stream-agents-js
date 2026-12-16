import { useMemo, useRef } from 'react';
import {
  type DimensionValue,
  PanResponder,
  Pressable,
  StyleSheet,
  Text as NativeText,
  TextInput,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import {
  choiceOptionsOf,
  errorsOf,
  followUpPlaceOf,
  textOf,
  useReplyState,
} from '@stream-io/stream-agents/react/a2ui';

import { DateTimeInputView } from './date-time/DateTimeInputView';

import type { A2UIComponentProps } from './types';

import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { A2UIChild } from '../surface/A2UINode';
import {
  A2UILabelContext,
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

export const Button = ({ node, props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const variant = textOf(props.variant);
  const errors = errorsOf(props);
  const disabled = props.isValid === false;
  const action =
    typeof props.action === 'function'
      ? (props.action as () => unknown)
      : undefined;
  const look: { container: ViewStyle; text: TextStyle } =
    variant === 'primary'
      ? {
          container: { backgroundColor: palette.accent },
          text: { color: palette.onAccent },
        }
      : variant === 'borderless'
        ? { container: styles.borderless, text: { color: palette.accent } }
        : {
            container: { backgroundColor: palette.subtleSurface },
            text: { color: palette.text },
          };
  const label = useMemo<TextStyle>(
    () => ({ ...sharedStyles.buttonText, ...look.text, ...theme.buttonText }),
    [look.text, theme.buttonText],
  );
  // A follow-up is a row of its own across the reply, parted from the one before by a hairline.
  const followUp =
    variant === 'borderless' ? followUpPlaceOf(node.context) : undefined;
  return (
    <View
      style={[
        styles.field,
        followUp && styles.followUp,
        followUp === 'after' && [
          styles.followUpAfter,
          { borderTopColor: palette.border },
        ],
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled || !action}
        onPress={() => void action?.()}
        style={({ pressed }) => [
          styles.button,
          look.container,
          followUp && styles.followUpButton,
          theme.button,
          { opacity: disabled ? 0.5 : pressed ? 0.7 : 1 },
        ]}
      >
        <A2UILabelContext.Provider value={label}>
          <A2UIChild node={props.child} />
        </A2UILabelContext.Provider>
      </Pressable>
      <Problems errors={errors} />
    </View>
  );
};

export const TextField = ({ props }: A2UIComponentProps) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  const variant = textOf(props.variant);
  const setValue = setterOf(props, 'value');
  const errors = errorsOf(props);
  const label = textOf(props.label);
  return (
    <View style={styles.field}>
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
          styles.input,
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

export const CheckBox = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const checked = props.value === true;
  const setValue = setterOf(props, 'value');
  const errors = errorsOf(props);
  return (
    <View style={styles.field}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: !setValue }}
        disabled={!setValue}
        onPress={() => setValue?.(!checked)}
        style={styles.choice}
      >
        <Mark checked={checked} />
        <NativeText style={[styles.choiceText, { color: palette.text }]}>
          {textOf(props.label)}
        </NativeText>
      </Pressable>
      <Problems errors={errors} />
    </View>
  );
};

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
    <View style={styles.field}>
      <FieldLabel text={textOf(props.label)} />
      {props.filterable === true ? (
        <TextInput
          onChangeText={setFilter}
          placeholder={t('common.search.label', 'Search')}
          placeholderTextColor={palette.secondaryText}
          style={[
            styles.input,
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
              style={styles.choice}
            >
              <Mark checked={isChosen} round={single} />
              <NativeText style={[styles.choiceText, { color: palette.text }]}>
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

export const Slider = ({ props }: A2UIComponentProps) => {
  const palette = usePalette();
  const min = typeof props.min === 'number' ? props.min : 0;
  const max =
    typeof props.max === 'number' && props.max > min ? props.max : min + 100;
  const steps =
    typeof props.steps === 'number' && props.steps > 0
      ? props.steps
      : undefined;
  const value = Math.min(
    Math.max(typeof props.value === 'number' ? props.value : min, min),
    max,
  );
  const setValue = setterOf(props, 'value');
  const width = useRef(0);
  const set = useRef(setValue);
  set.current = setValue;
  const valueAt = (x: number) => {
    const share =
      width.current > 0 ? Math.min(Math.max(x / width.current, 0), 1) : 0;
    const raw = min + share * (max - min);
    if (!steps) return raw;
    const step = (max - min) / steps;
    return min + Math.round((raw - min) / step) * step;
  };
  const valueAtRef = useRef(valueAt);
  valueAtRef.current = valueAt;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: ({ nativeEvent }) =>
          set.current?.(valueAtRef.current(nativeEvent.locationX)),
        onPanResponderMove: ({ nativeEvent }) =>
          set.current?.(valueAtRef.current(nativeEvent.locationX)),
        onPanResponderTerminationRequest: () => false,
        onStartShouldSetPanResponder: () => true,
      }),
    [],
  );
  const share = `${((value - min) / (max - min)) * 100}%` as DimensionValue;
  const step = steps ? (max - min) / steps : (max - min) / 10;
  return (
    <View style={styles.field}>
      <FieldLabel text={textOf(props.label)} />
      <View
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        accessibilityRole="adjustable"
        accessibilityValue={{ max, min, now: value }}
        onAccessibilityAction={({ nativeEvent }) =>
          setValue?.(
            Math.min(
              Math.max(
                value + (nativeEvent.actionName === 'increment' ? step : -step),
                min,
              ),
              max,
            ),
          )
        }
        onLayout={({ nativeEvent }) => {
          width.current = nativeEvent.layout.width;
        }}
        style={styles.slider}
        {...responder.panHandlers}
      >
        <View style={[styles.track, { backgroundColor: palette.border }]}>
          <View
            style={[
              styles.trackFill,
              { backgroundColor: palette.accent, width: share },
            ]}
          />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              backgroundColor: palette.surface,
              borderColor: palette.accent,
              left: share,
            },
          ]}
        />
      </View>
    </View>
  );
};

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
    <View style={styles.field}>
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

const styles = StyleSheet.create({
  borderless: { paddingHorizontal: 0 },
  followUp: { alignSelf: 'stretch' },
  followUpAfter: { borderTopWidth: StyleSheet.hairlineWidth },
  followUpButton: { alignItems: 'flex-start', alignSelf: 'stretch' },
  button: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: 10,
  },
  chip: { borderWidth: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: primitives.spacingXs },
  choice: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingVertical: 6,
  },
  choiceText: { flexShrink: 1, fontSize: primitives.typographyFontSizeMd },
  field: { gap: primitives.spacingXxs },
  input: {
    borderRadius: primitives.radiusMd,
    borderWidth: 1,
    fontSize: primitives.typographyFontSizeMd,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  longText: { minHeight: 80, textAlignVertical: 'top' },
  slider: { height: 32, justifyContent: 'center' },
  thumb: {
    borderRadius: 11,
    borderWidth: 2,
    height: 22,
    marginLeft: -11,
    position: 'absolute',
    width: 22,
  },
  track: { borderRadius: 2, height: 4, overflow: 'hidden' },
  trackFill: { height: 4 },
});
