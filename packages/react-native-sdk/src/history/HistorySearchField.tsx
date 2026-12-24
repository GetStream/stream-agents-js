import { useStableCallback } from '@stream-io/stream-agents/react';
import { type ComponentRef, type RefObject, useEffect, useState } from 'react';
import {
  BackHandler,
  I18nManager,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

/** The search of the history: a field, with a button that empties it. */
export const HistorySearchField = ({
  disabled,
  inputRef,
  onClear,
  onSearch,
  search,
}: {
  /** Without any conversations there is nothing to search. */
  readonly disabled: boolean;
  readonly inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  readonly onClear: () => void;
  readonly onSearch: (text: string) => void;
  readonly search: string;
}) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  const { Clear, Search } = useAIIcons();
  const [focused, setFocused] = useState(false);
  const label = t('history.search.label', 'Search');

  // Android's Back hides the keyboard, then empties the search, and only then closes the drawer.
  const clear = useStableCallback(onClear);
  const isEmptiedByBack = focused && search !== '';
  useEffect(() => {
    if (!isEmptiedByBack) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      clear();
      return true;
    });
    return () => back.remove();
  }, [clear, isEmptiedByBack]);

  return (
    <View
      style={[
        styles.ring,
        focused && { borderColor: colors.borderUtilityFocused },
      ]}
    >
      <View
        style={[
          styles.field,
          {
            borderColor: focused
              ? colors.borderUtilityActive
              : disabled
                ? colors.borderCoreSubtle
                : colors.borderCoreDefault,
          },
          history?.search,
        ]}
      >
        <Search
          color={disabled ? colors.textDisabled : colors.textTertiary}
          size={20}
        />
        <TextInput
          accessibilityLabel={label}
          accessibilityState={{ disabled }}
          autoCorrect={false}
          editable={!disabled}
          onBlur={() => setFocused(false)}
          onChangeText={onSearch}
          onFocus={() => setFocused(true)}
          placeholder={label}
          placeholderTextColor={
            disabled ? colors.textDisabled : colors.inputTextPlaceholder
          }
          ref={inputRef}
          returnKeyType="search"
          selectionColor={colors.systemCaret}
          style={[
            styles.input,
            { color: colors.textPrimary },
            history?.searchInput,
          ]}
          value={search}
        />
        {search ? (
          <Pressable
            accessibilityLabel={t(
              'history.search.clear.accessibilityLabel',
              'Clear search',
            )}
            accessibilityRole="button"
            onPress={onClear}
            style={styles.clear}
          >
            <Clear color={colors.textPrimary} size={20} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  clear: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    marginEnd: -primitives.spacingMd,
    // Within the field's border, so the field keeps its height as it comes and goes.
    marginVertical: -1,
    width: 48,
  },
  field: {
    alignItems: 'center',
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    minHeight: 48,
    paddingHorizontal: primitives.spacingMd,
  },
  input: {
    flex: 1,
    fontSize: primitives.typographyFontSizeMd,
    paddingVertical: primitives.spacingSm,
    textAlign: I18nManager.isRTL ? 'right' : 'left',
  },
  // The focus ring, drawn around the field in the room its row leaves.
  ring: {
    borderColor: 'transparent',
    borderRadius: 26,
    borderWidth: 2,
    marginHorizontal: primitives.spacingMd - 2,
    marginVertical: primitives.spacingXs - 2,
  },
});
