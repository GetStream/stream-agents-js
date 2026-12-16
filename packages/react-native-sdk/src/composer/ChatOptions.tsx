import {
  type ChatOption,
  type ChatOptionsListProps,
  chatOptionWords,
  thinkHarderChatOptionWith,
  toggledChatOption,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import type { ReactNode } from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useAIIcons } from '../icons';
import { Close } from '../internal/icons/Close';
import { CameraIcon, ImageIcon } from '../internal/icons/ComposerIcons';
import { POP_IN, POP_OUT } from '../internal/motion';
import { primitives } from '../internal/tokens';
import { type StreamTFunction, useAgentTranslation } from '../i18n';
import { useAgentTheme } from '../theme';
import type { MessageComposerState } from './MessageComposerState';

// The bulb of "Think harder", in the colour of the chip it shows on.
const ThinkHarderIcon = () => {
  const { Reasoning } = useAIIcons();
  const { chatOptions, colors } = useAgentTheme();
  return (
    <Reasoning
      color={chatOptions?.chipText ?? colors.accentPrimary}
      size={20}
    />
  );
};

/**
 * "Think harder": a way to ask with a higher `reasoningEffort`, `high` unless told otherwise. Its
 * title and description are translated with `t`, the one `useAgentTranslation()` gives.
 */
export const thinkHarderChatOption: (
  t: StreamTFunction,
  reasoningEffort?: string,
) => ChatOption = thinkHarderChatOptionWith(<ThinkHarderIcon />);

/**
 * The items of the chat options menu, one per option, each with its icon, title and description:
 * the counterpart of iOS's `ChatOptionsList`, for a picker of the app's own. `MessageComposer`'s
 * attach menu shows them as its agent actions.
 */
export const ChatOptionsList = ({
  onSelect,
  options,
  selectedId,
}: ChatOptionsListProps) => {
  const { t } = useAgentTranslation();
  const { chatOptions: theme } = useAgentTheme();

  return (
    <View style={[styles.list, theme?.list]}>
      {options.map((option) => (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: option.id === selectedId }}
          key={option.id}
          onPress={() => onSelect(option)}
          style={({ pressed }) => [
            styles.item,
            { opacity: pressed ? 0.7 : 1 },
            theme?.item,
          ]}
        >
          {option.icon ? (
            <View style={[styles.itemIcon, theme?.itemIcon]}>
              {option.icon}
            </View>
          ) : null}
          <View style={styles.itemText}>
            <Text
              style={[
                styles.itemTitle,
                { color: theme?.titleText },
                theme?.itemTitle,
              ]}
            >
              {chatOptionWords(option, t).title}
            </Text>
            {chatOptionWords(option, t).description ? (
              <Text
                style={[
                  styles.itemDescription,
                  { color: theme?.descriptionText },
                  theme?.itemDescription,
                ]}
              >
                {chatOptionWords(option, t).description}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
};

/** What the `ComposerPickerView` slot renders: the attach menu the leading button opens. */
export type ComposerPickerParams = {
  readonly composer: MessageComposerState;
  /** Whether the menu offers photos: the camera and the library. */
  readonly enableAttachments: boolean;
  /** Opens the photo library, and adds what the person picks. Settles once it has closed. */
  readonly onPickPhotos: () => Promise<void>;
  /** Opens the camera, and adds the photo the person takes. Settles once it has closed. */
  readonly onTakePhoto: () => Promise<void>;
};

type MenuItemProps = {
  readonly icon: ReactNode;
  readonly title: string;
  readonly onPress: () => void;
  readonly checked?: boolean | undefined;
};

const MenuItem = ({ checked, icon, onPress, title }: MenuItemProps) => {
  const {
    composer: { menuItem, menuItemLabel, text },
  } = useAgentTheme();
  return (
    <Pressable
      accessibilityRole={checked === undefined ? 'button' : 'radio'}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuItem,
        { opacity: pressed ? 0.7 : 1 },
        menuItem,
      ]}
    >
      <View style={styles.menuItemContent}>
        <View style={styles.menuItemIcon}>{icon}</View>
        <Text
          numberOfLines={1}
          style={[styles.menuItemLabel, { color: text }, menuItemLabel]}
        >
          {title}
        </Text>
      </View>
    </Pressable>
  );
};

/**
 * The attach menu the composer's plus opens, above it: the camera and photos, then the agent
 * actions, the ways to ask. Picking a way to ask again takes it back. The composer closes it on a
 * tap outside it or on the plus, which shows a close button while it is open.
 */
export const MessageComposerPickerView = ({
  composer,
  enableAttachments,
  onPickPhotos,
  onTakePhoto,
}: ComposerPickerParams) => {
  const { t } = useAgentTranslation();
  const {
    composer: { background, border, icon, menu, menuDivider },
    shapes,
  } = useAgentTheme();
  const { chatOptions, pickerShown, selectedChatOption } =
    useMessageComposerState(composer);

  if (!pickerShown) {
    return null;
  }

  const close = () => composer.setPickerShown(false);
  const opening = (open: () => Promise<void>) => () => {
    close();
    void open();
  };
  const iconColor = icon ?? '#1A1B25';

  return (
    <Animated.View
      entering={POP_IN}
      exiting={POP_OUT}
      style={[
        styles.menu,
        styles.menuOrigin,
        {
          backgroundColor: background,
          borderColor: border,
          borderRadius: shapes.menu,
        },
        menu,
      ]}
      testID="ai-composer-attach-menu"
    >
      {enableAttachments ? (
        <>
          <MenuItem
            icon={<CameraIcon color={iconColor} />}
            onPress={opening(onTakePhoto)}
            title={t('composer.camera.label', 'Camera')}
          />
          <MenuItem
            icon={<ImageIcon color={iconColor} />}
            onPress={opening(onPickPhotos)}
            title={t('composer.photos.label', 'Photos')}
          />
        </>
      ) : null}
      {enableAttachments && chatOptions.length > 0 ? (
        <View style={styles.menuSeparator}>
          <View
            style={[
              styles.menuDivider,
              { backgroundColor: border },
              menuDivider,
            ]}
          />
        </View>
      ) : null}
      {chatOptions.map((option) => (
        <MenuItem
          checked={option.id === selectedChatOption?.id}
          icon={option.icon}
          key={option.id}
          onPress={() => {
            // Picking the option already picked removes it.
            composer.selectChatOption(
              toggledChatOption(selectedChatOption, option),
            );
            close();
          }}
          title={chatOptionWords(option, t).title}
        />
      ))}
    </Animated.View>
  );
};

export type SelectedChatOptionChipProps = {
  readonly option: ChatOption;
  readonly onRemove: () => void;
  readonly disabled?: boolean | undefined;
};

/** The way to ask the person picked, with a button that takes it back. */
export const SelectedChatOptionChip = ({
  disabled,
  onRemove,
  option,
}: SelectedChatOptionChipProps) => {
  const { t } = useAgentTranslation();
  const { chatOptions: theme } = useAgentTheme();
  const shown = chatOptionWords(option, t);
  const title = shown.shortTitle ?? shown.title;

  return (
    <View
      style={[
        styles.chip,
        { backgroundColor: theme?.chipBackground },
        theme?.chip,
      ]}
      testID="ai-selected-chat-option"
    >
      {option.icon ? (
        <View style={[styles.chipIcon, theme?.chipIcon]}>{option.icon}</View>
      ) : null}
      <Text
        style={[styles.chipTitle, { color: theme?.chipText }, theme?.chipTitle]}
      >
        {title}
      </Text>
      <Pressable
        accessibilityLabel={t(
          'composer.chatOptions.remove.accessibilityLabel',
          'Remove {{ title }}',
          { title },
        )}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={onRemove}
        style={[styles.chipRemoveButton, theme?.chipRemoveButton]}
      >
        <Close height={20} pathFill={theme?.chipText} width={20} />
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  // It grows out of the plus, at its start corner.
  menuOrigin: {
    transformOrigin: I18nManager.isRTL ? 'right bottom' : 'left bottom',
  },
  chip: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: primitives.radiusXl,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    padding: primitives.spacingXs,
  },
  chipIcon: { alignItems: 'center', justifyContent: 'center' },
  chipRemoveButton: { alignItems: 'center', justifyContent: 'center' },
  chipTitle: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  item: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: primitives.spacingMd,
  },
  itemDescription: {
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
  },
  itemIcon: { alignItems: 'center', justifyContent: 'center' },
  itemText: { flex: 1 },
  itemTitle: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  menu: {
    borderWidth: 1,
    bottom: '100%',
    elevation: 6,
    marginBottom: primitives.spacingXs,
    overflow: 'hidden',
    paddingVertical: primitives.spacingXxs,
    position: 'absolute',
    shadowColor: 'hsla(0, 0%, 0%, 0.24)',
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.24,
    shadowRadius: 12,
    start: 0,
    width: 204,
  },
  menuDivider: { height: 1 },
  menuItem: {
    height: 40,
    paddingHorizontal: primitives.spacingXxs,
  },
  menuItemContent: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingHorizontal: primitives.spacingSm,
  },
  menuItemIcon: {
    alignItems: 'center',
    height: 20,
    justifyContent: 'center',
    width: 20,
  },
  menuItemLabel: {
    flex: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  menuSeparator: { height: 8, justifyContent: 'center' },
  list: { gap: primitives.spacingMd, paddingVertical: primitives.spacingMd },
});
