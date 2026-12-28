import type { VoiceCaption } from '@stream-io/stream-agents/voice';
import type { ReactNode } from 'react';

import { cx } from '../internal/utils.js';

export type VoiceCaptionsProps = {
  /**
   * What is being said, a sentence at a time, and whether it shows: while it is said, and a
   * moment after. It fades otherwise.
   */
  readonly caption: VoiceCaption | undefined;
  /** What shows while nothing is being said, such as "Thinking...". Nothing by default. */
  readonly status?: string | undefined;
  readonly className?: string | undefined;
};

/** The captions of the call: the sentence being said, or else what the call is doing. */
export const VoiceCaptions = ({
  caption,
  className,
  status,
}: VoiceCaptionsProps) => {
  const isStatus = !!status && !(caption?.isVisible && caption.text);
  return (
    <div className={cx('str-agents__voice-captions', className)}>
      {!isStatus && caption?.text && (
        <Lines
          className={cx(
            caption.isPerson && 'str-agents__voice-captions__text--person',
            caption.isVisible && 'str-agents__voice-captions__text--visible',
          )}
        >
          {caption.text}
        </Lines>
      )}
      {/* Always there, for its words to be announced as they come. What is said is heard. Apart from
          the caption, whose last words would otherwise flash as the status goes. */}
      <div className="str-agents__voice-captions__status" role="status">
        {isStatus && (
          <Lines className="str-agents__voice-captions__text--status str-agents__voice-captions__text--visible">
            {status}
          </Lines>
        )}
      </div>
    </div>
  );
};

/** The last lines of `children`, where the newest words are. */
const Lines = ({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className: string;
}) => (
  <p className={cx('str-agents__voice-captions__text', className)}>
    <span className="str-agents__voice-captions__lines">
      <span>{children}</span>
    </span>
  </p>
);
