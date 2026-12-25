import { StyleSheet, Text, View } from 'react-native';

import { useAgentTranslation } from '../i18n';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { CallTime } from './CallTime';

export type VoiceTopBarProps = {
  /** Who the person talks to: `VoiceView`'s `title`. */
  readonly title: string;
  /** Whether the call is being joined. */
  readonly isConnecting: boolean;
  /** When it was joined, in milliseconds since the epoch: undefined while it is not. */
  readonly joinedAt: number | undefined;
};

/** Over the call: who the person talks to, and how long the call has lasted. */
export const VoiceTopBar = ({
  isConnecting,
  joinedAt,
  title,
}: VoiceTopBarProps) => {
  const { t } = useAgentTranslation();
  const { colors, voice } = useAgentTheme();
  const status = (text: string) => (
    <Text
      style={[styles.status, { color: colors.textSecondary }, voice?.status]}
    >
      {text}
    </Text>
  );
  return (
    <View style={[styles.container, voice?.header]}>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.title, { color: colors.textPrimary }, voice?.title]}
      >
        {title}
      </Text>
      {joinedAt !== undefined ? (
        <CallTime joinedAt={joinedAt}>
          {(duration) =>
            status(
              t('voice.call.duration.label', 'Voice chat · {{ duration }}', {
                duration,
              }),
            )
          }
        </CallTime>
      ) : (
        status(
          isConnecting
            ? t('voice.call.connecting.label', 'Connecting...')
            : // The line keeps its height, so the glow does not move once it is started.
              ' ',
        )
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: primitives.spacingXxs,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingSm,
  },
  status: {
    fontSize: primitives.typographyFontSizeSm,
    fontVariant: ['tabular-nums'],
    lineHeight: primitives.typographyLineHeightNormal,
  },
  title: {
    fontSize: primitives.typographyFontSizeMd,
    fontWeight: '600',
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
