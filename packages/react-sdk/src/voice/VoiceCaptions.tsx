import type { VoiceCaption } from '@stream-io/stream-agents/video';

import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type VoiceCaptionsProps = {
  /**
   * What is being said, a sentence at a time, and whether it shows: while it is said, and a
   * moment after. It fades otherwise.
   */
  readonly caption: VoiceCaption | undefined;
  /** Says that the person is muted while no caption shows. False by default. */
  readonly isMuted?: boolean | undefined;
  readonly className?: string | undefined;
};

/** Closed captions of the call: the sentence being said, the person's set apart from the agent's. */
export const VoiceCaptions = ({
  caption,
  className,
  isMuted = false,
}: VoiceCaptionsProps) => {
  const { t } = useAgentTranslation();
  return (
    <div className={cx('str-agents__voice-captions', className)}>
      {isMuted && !caption?.isVisible ? (
        // Apart from the caption, whose last words would otherwise flash as this goes.
        <p
          className="str-agents__voice-captions__text str-agents__voice-captions__text--muted str-agents__voice-captions__text--visible"
          key="muted"
        >
          {t('voice.muted.text', "You're muted")}
        </p>
      ) : (
        <p
          className={cx(
            'str-agents__voice-captions__text',
            caption?.isPerson && 'str-agents__voice-captions__text--person',
            caption?.isVisible && 'str-agents__voice-captions__text--visible',
          )}
          key="caption"
        >
          {caption?.text ?? ''}
        </p>
      )}
    </div>
  );
};
