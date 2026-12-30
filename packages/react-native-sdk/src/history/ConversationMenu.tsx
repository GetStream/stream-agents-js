import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAIIcons } from '../icons';
import { useAgentTranslation } from '../i18n';
import { shadowColorOf } from '../internal/shadow';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

/** Where the button that opened the menu is in the window. */
export type MenuAnchor = {
  readonly bottom: number;
  readonly left: number;
  /** How far its right edge is from the window's. */
  readonly right: number;
};

/** What can be done with a conversation, under the button that opened it. */
export const ConversationMenu = ({
  anchor,
  isPinned,
  onClose,
  onDelete,
  onPin,
  onRename,
}: {
  readonly anchor: MenuAnchor;
  readonly isPinned: boolean;
  readonly onClose: () => void;
  readonly onDelete: () => void;
  readonly onPin: () => void;
  readonly onRename: () => void;
}) => {
  const { t } = useAgentTranslation();
  const { colors, history } = useAgentTheme();
  const { Delete, Edit, Pin, Unpin } = useAIIcons();
  const items = [
    {
      color: colors.textPrimary,
      Icon: isPinned ? Unpin : Pin,
      iconColor: colors.textSecondary,
      label: isPinned
        ? t('history.row.unpin.label', 'Unpin')
        : t('history.row.pin.label', 'Pin'),
      onPress: onPin,
    },
    {
      color: colors.textPrimary,
      Icon: Edit,
      iconColor: colors.textSecondary,
      label: t('history.row.rename.label', 'Rename'),
      onPress: onRename,
    },
    {
      color: colors.accentError,
      Icon: Delete,
      iconColor: colors.accentError,
      label: t('history.row.delete.label', 'Delete'),
      onPress: onDelete,
    },
  ];
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        accessibilityLabel={t('common.close.label', 'Close')}
        accessibilityRole="button"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
        testID="ai-history-menu-backdrop"
      />
      <View
        accessibilityRole="menu"
        style={[
          styles.menu,
          {
            backgroundColor: colors.backgroundCoreElevation2,
            borderColor: colors.borderCoreDefault,
            end: I18nManager.isRTL ? anchor.left : anchor.right,
            shadowColor: shadowColorOf(colors),
            top: anchor.bottom,
          },
          history?.menu,
        ]}
      >
        {items.map(({ color, Icon, iconColor, label, onPress }) => (
          <Pressable
            accessibilityRole="button"
            key={label}
            onPress={onPress}
            style={({ pressed }) => [
              styles.item,
              pressed && { backgroundColor: colors.backgroundUtilitySelected },
              history?.menuItem,
            ]}
          >
            <Icon color={iconColor} size={20} />
            <Text style={[styles.label, { color }, history?.menuItemLabel]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  item: {
    alignItems: 'center',
    borderRadius: primitives.radiusMd,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    marginHorizontal: primitives.spacingXxs,
    minHeight: 40,
    paddingHorizontal: primitives.spacingSm,
  },
  label: {
    flex: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  menu: {
    borderRadius: primitives.radiusLg,
    borderWidth: 1,
    elevation: 6,
    paddingVertical: primitives.spacingXxs,
    position: 'absolute',
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    width: 250,
  },
});
