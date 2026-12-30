import { createContext, useMemo } from 'react';
import {
  Text as NativeText,
  StyleSheet,
  type TextStyle,
  View,
} from 'react-native';

import { primitives } from '../../internal/tokens';
import { useAgentTheme } from '../../theme/context';

// Whether a Text is the label of a Button, where it shows as words rather than as Markdown.
export const A2UILabelContext = createContext<TextStyle | undefined>(undefined);

export const stringsOf = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

export const setterOf = (props: Record<string, unknown>, key: string) => {
  const setter = props[`set${key.charAt(0).toUpperCase()}${key.slice(1)}`];
  return typeof setter === 'function'
    ? (setter as (value: unknown) => void)
    : undefined;
};

// The look of the catalog's parts the app's theme sets.
export const useA2UITheme = () => useAgentTheme().a2ui ?? {};

// The catalog's colors: the theme's `a2ui.colors`, over ones from the AI components' own.
export const usePalette = () => {
  const { a2ui, colors } = useAgentTheme();
  const own = a2ui?.colors;
  return useMemo(
    () => ({
      accent: colors.accentPrimary,
      border: colors.borderCoreDefault,
      error: colors.accentError,
      onAccent: colors.textOnAccent,
      secondaryText: colors.textTertiary,
      subtleSurface: colors.backgroundCoreSurfaceSubtle,
      surface: colors.backgroundCoreElevation1,
      text: colors.textPrimary,
      ...own,
    }),
    [colors, own],
  );
};

// An accent color at `alpha`, for what is selected.
export const tint = (color: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(color)
    ? `${color}${Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0')}`
    : color;

// What a part's checks found, under it.
export const Problems = ({ errors }: { errors: string[] }) => {
  const palette = usePalette();
  return errors.length ? (
    <NativeText
      accessibilityRole="alert"
      style={[sharedStyles.problems, { color: palette.error }]}
    >
      {errors.join(' ')}
    </NativeText>
  ) : null;
};

export const FieldLabel = ({ text }: { text: string }) => {
  const theme = useA2UITheme();
  const palette = usePalette();
  return text ? (
    <NativeText
      style={[
        sharedStyles.label,
        { color: palette.secondaryText },
        theme.label,
      ]}
    >
      {text}
    </NativeText>
  ) : null;
};

export const Mark = ({
  checked,
  round,
}: {
  checked: boolean;
  round?: boolean;
}) => {
  const palette = usePalette();
  return (
    <View
      style={[
        sharedStyles.mark,
        round && sharedStyles.markRound,
        {
          backgroundColor: checked ? palette.accent : palette.surface,
          borderColor: checked ? palette.accent : palette.border,
        },
      ]}
    >
      {checked ? (
        <View
          style={[sharedStyles.markDot, { backgroundColor: palette.onAccent }]}
        />
      ) : null}
    </View>
  );
};

export const sharedStyles = StyleSheet.create({
  buttonText: { fontSize: primitives.typographyFontSizeMd, fontWeight: '600' },
  capsule: {
    borderRadius: 9999,
    paddingHorizontal: primitives.spacingSm,
    paddingVertical: primitives.spacingXs,
  },
  capsuleText: { fontSize: primitives.typographyFontSizeSm, fontWeight: '600' },
  flex: { gap: primitives.spacingXs },
  label: { fontSize: primitives.typographyFontSizeSm },
  mark: {
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 1.5,
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  markDot: { borderRadius: 4, height: 8, width: 8 },
  markRound: { borderRadius: 10 },
  problems: { fontSize: primitives.typographyFontSizeXs },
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
});
