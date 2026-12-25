import type {
  AgentSessionState,
  VoiceCallRecord,
} from '@stream-io/stream-agents/chat';
import { useStateStore } from '@stream-io/stream-agents/react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useEmptyStage } from '../composer/suggestions/emptyStage';
import { useAgentTranslation } from '../i18n';
import { callTimeOf } from '../internal/callTime';
import {
  CallFailedIcon,
  PhoneDownSmallIcon,
  WaveformSmallIcon,
} from '../internal/icons/CallIcons';
import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';
import { useComponentOverrides } from './component-factory/context';
import { voiceCallsOf } from './message-list/rows';

export type VoiceCallStatusViewProps = {
  /** The call, once it is over: one of `state.voiceCalls`. */
  readonly call: VoiceCallRecord;
};

/** The line a voice call leaves in the conversation: how long it lasted, or that it came to nothing. */
export const VoiceCallStatusView = ({ call }: VoiceCallStatusViewProps) => {
  const { t } = useAgentTranslation();
  const { colors, voice } = useAgentTheme();
  const { icon, text } = (() => {
    switch (call.outcome) {
      case 'failed':
        return {
          icon: <CallFailedIcon color={colors.accentError} />,
          text: t('voice.call.failed.label', 'Voice chat failed'),
        };
      case 'cancelled':
        return {
          icon: <PhoneDownSmallIcon color={colors.textSecondary} />,
          text: t('voice.call.cancelled.label', 'Voice chat cancelled'),
        };
      default:
        return {
          icon: <WaveformSmallIcon color={colors.textSecondary} />,
          text: t('voice.call.duration.label', 'Voice chat · {{ duration }}', {
            duration: callTimeOf(call.durationMs ?? 0),
          }),
        };
    }
  })();
  return (
    <View
      accessible
      style={[styles.container, voice?.callStatus]}
      testID="ai-voice-call-status"
    >
      {icon}
      <Text
        style={[
          styles.text,
          { color: colors.textSecondary },
          voice?.callStatusText,
        ]}
      >
        {text}
      </Text>
    </View>
  );
};

/**
 * The calls of a conversation nothing was said in, at its top. They fade as the starters open, whose
 * greeting goes up to where they are.
 */
export const EmptyVoiceCalls = ({
  state,
}: {
  readonly state: AgentSessionState;
}) => {
  const { VoiceCallStatus = VoiceCallStatusView } = useComponentOverrides();
  const { calls } = useStateStore(state.voiceCalls, voiceCallsOf);
  const { progress } = useEmptyStage();
  const fade = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  return calls.length > 0 ? (
    <Animated.View pointerEvents="none" style={[styles.empty, fade]}>
      {calls.map((call) => (
        <VoiceCallStatus call={call} key={call.id} />
      ))}
    </Animated.View>
  ) : null;
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: primitives.spacingXs,
    minHeight: 36,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingXs,
  },
  empty: {
    end: 0,
    paddingTop: primitives.spacingMd,
    position: 'absolute',
    start: 0,
    top: 0,
  },
  text: {
    flexShrink: 1,
    fontSize: primitives.typographyFontSizeSm,
    lineHeight: primitives.typographyLineHeightNormal,
  },
});
