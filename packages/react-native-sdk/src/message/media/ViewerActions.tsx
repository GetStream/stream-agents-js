import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  type StyleProp,
  View,
  type ViewStyle,
} from 'react-native';

import { useAIIcons } from '../../icons';
import { useAgentTranslation } from '../../i18n';
import { primitives } from '../../internal/tokens';
import { useAgentTheme } from '../../theme/context';
import { savePhoto, sharePhoto } from './photoActions';

const SAVED_FOR_MS = 2000;

type ViewerActionsProps = {
  readonly name: string;
  readonly photo: MessageAttachment;
  readonly style: StyleProp<ViewStyle>;
};

/** What the photo shown offers: to share it, and to save it when the app has what that takes. */
export const ViewerActions = ({ name, photo, style }: ViewerActionsProps) => {
  const { t } = useAgentTranslation();
  const { colors } = useAgentTheme();
  const { Check, Download, Share } = useAIIcons();
  const [saved, setSaved] = useState<MessageAttachment>();
  const busy = useRef(false);
  useEffect(() => {
    if (!saved) return undefined;
    const timer = setTimeout(() => setSaved(undefined), SAVED_FOR_MS);
    return () => clearTimeout(timer);
  }, [saved]);

  if (!sharePhoto && !savePhoto) return null;
  const run = (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    action()
      .catch((error: unknown) => {
        if (__DEV__) console.warn(error);
      })
      .finally(() => {
        busy.current = false;
      });
  };
  const share = () => run(async () => sharePhoto?.(photo, name));
  const save = () =>
    run(async () => {
      await savePhoto?.(photo, name);
      setSaved(photo);
      AccessibilityInfo.announceForAccessibility(
        t('message.media.saved.label', 'Saved'),
      );
    });
  const color = colors.buttonSecondaryText;
  return (
    <View style={[styles.actions, style]}>
      {sharePhoto ? (
        <Pressable
          accessibilityLabel={t('common.share.label', 'Share')}
          accessibilityRole="button"
          onPress={share}
          style={({ pressed }) => [
            styles.action,
            { opacity: pressed ? 0.5 : 1 },
          ]}
        >
          <Share color={color} size={20} />
        </Pressable>
      ) : null}
      {savePhoto ? (
        <Pressable
          accessibilityLabel={t('message.media.download.label', 'Download')}
          accessibilityRole="button"
          onPress={save}
          style={({ pressed }) => [
            styles.action,
            { opacity: pressed ? 0.5 : 1 },
          ]}
        >
          {saved === photo ? (
            <Check color={color} size={20} />
          ) : (
            <Download color={color} size={20} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  action: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 32,
  },
  actions: {
    flexDirection: 'row',
    gap: primitives.spacingXs,
    paddingHorizontal: primitives.spacingXs,
  },
});
