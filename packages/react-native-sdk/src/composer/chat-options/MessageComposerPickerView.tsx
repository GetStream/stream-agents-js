import {
  chatOptionWords,
  toggledChatOption,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import type { ReactNode } from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import {
  CameraIcon,
  FolderIcon,
  ImageIcon,
} from '../../internal/icons/ComposerIcons';
import { POP_IN, POP_OUT } from '../../internal/motion';
import { primitives } from '../../internal/tokens';
import { useAgentTranslation } from '../../i18n/index';
import { useAgentTheme } from '../../theme/context';
import type { MessageComposerState } from '../MessageComposerState';

/** What the `ComposerPickerView` slot renders: the attach menu the leading button opens. */
export type ComposerPickerParams = {
  readonly composer: MessageComposerState;
  /** Whether the menu offers photos: the camera and the library. */
  readonly enableAttachments: boolean;
  /** Opens the photo library, and adds what the person picks. Settles once it has closed. */
  readonly onPickPhotos: () => Promise<void>;
  /**
   * Opens the file picker for a PDF or Word file, and adds it. Settles once it has closed.
   * Undefined where none can be added.
   */
  readonly onPickFiles?: (() => Promise<void>) | undefined;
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
    colors: { backgroundCoreOnElevation },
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
        <View
          style={[
            styles.menuItemIcon,
            icon ? { backgroundColor: backgroundCoreOnElevation } : null,
          ]}
        >
          {icon}
        </View>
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
 * The attach menu the composer's plus opens, growing out of it and over it: the camera, photos and
 * files, then the agent actions, the ways to ask. Picking a way to ask again takes it back. The
 * composer closes it on a tap outside it.
 */
export const MessageComposerPickerView = ({
  composer,
  enableAttachments,
  onPickFiles,
  onPickPhotos,
  onTakePhoto,
}: ComposerPickerParams) => {
  const { t } = useAgentTranslation();
  const {
    colors: { textSecondary: iconColor },
    composer: { background, border, menu, menuDivider },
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
      {onPickFiles ? (
        <MenuItem
          icon={<FolderIcon color={iconColor} />}
          onPress={opening(onPickFiles)}
          title={t('composer.files.label', 'Files')}
        />
      ) : null}
      {(enableAttachments || onPickFiles) && chatOptions.length > 0 ? (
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

const styles = StyleSheet.create({
  // It grows out of the plus, at its start corner.
  menuOrigin: {
    transformOrigin: I18nManager.isRTL ? 'right bottom' : 'left bottom',
  },
  menu: {
    borderWidth: 1,
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.11), 0 2px 6px rgba(0, 0, 0, 0.07)',
    // Its bottom edge is the composer's, 48 under the plus's row.
    bottom: -48,
    gap: 2,
    paddingVertical: primitives.spacingSm,
    position: 'absolute',
    start: 0,
    width: 256,
  },
  menuDivider: { height: 1 },
  menuItem: { height: 48, paddingHorizontal: primitives.spacingXs },
  menuItemContent: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingHorizontal: primitives.spacingSm,
  },
  menuItemIcon: {
    alignItems: 'center',
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  menuItemLabel: {
    flex: 1,
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
  menuSeparator: { height: 8, justifyContent: 'center' },
});
