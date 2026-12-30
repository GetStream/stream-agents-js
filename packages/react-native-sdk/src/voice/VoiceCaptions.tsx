import type { VoiceCaption } from '@stream-io/stream-agents/voice';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { primitives } from '../internal/tokens';
import { useAgentTheme } from '../theme/context';

export type VoiceCaptionsProps = {
  /**
   * What is being said, a sentence at a time, and whether it shows: while it is said, and a
   * moment after.
   */
  readonly caption: VoiceCaption | undefined;
  /** What shows while nothing is being said, such as "Thinking...". Without it, it fades out. */
  readonly status?: string | undefined;
  readonly style?: ViewStyle | undefined;
};

/** The captions of the call: the sentence being said, or else what the call is doing. */
export const VoiceCaptions = ({
  caption,
  status,
  style,
}: VoiceCaptionsProps) => {
  const { colors, voice } = useAgentTheme();
  // As laid out, since a larger text size does not scale it evenly.
  const [line, setLine] = useState<number>();
  const isSaid = caption?.isVisible === true && !!caption.text;
  const isStatus = !isSaid && !!status;
  const visible = isSaid || isStatus;
  const text = isStatus ? status : caption?.text;
  const opacity = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    opacity.value = withTiming(visible ? 1 : 0, { duration: 200 });
  }, [opacity, visible]);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View style={[styles.container, style]}>
      {text ? (
        <Animated.View
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
          style={[
            styles.caption,
            { backgroundColor: colors.backgroundCoreSurfaceSubtle },
            voice?.caption,
            fade,
          ]}
        >
          <View
            style={[
              styles.lines,
              line === undefined ? null : { maxHeight: 3 * line },
            ]}
          >
            <Animated.Text
              accessibilityLiveRegion={isStatus ? 'polite' : 'none'}
              onTextLayout={({ nativeEvent }) =>
                setLine(nativeEvent.lines[0]?.height)
              }
              style={[
                styles.text,
                { color: isStatus ? colors.textSecondary : colors.textPrimary },
                voice?.captionText,
              ]}
            >
              {text}
            </Animated.Text>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
};

const LINE = primitives.typographyLineHeightNormal;

const styles = StyleSheet.create({
  caption: {
    borderRadius: primitives.radiusXl,
    paddingHorizontal: primitives.spacingMd,
    paddingVertical: primitives.spacingSm,
  },
  // Room for two lines, so the glow stays in place between captions.
  container: {
    alignSelf: 'stretch',
    justifyContent: 'flex-end',
    minHeight: 2 * LINE + 2 * primitives.spacingSm,
  },
  // The last lines show, so the newest words do. `scroll` clips like `hidden`, and lets the text
  // be as tall as it is.
  lines: { justifyContent: 'flex-end', overflow: 'scroll' },
  text: {
    fontSize: primitives.typographyFontSizeMd,
    lineHeight: LINE,
    textAlign: 'center',
  },
});
