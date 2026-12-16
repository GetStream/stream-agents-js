import { useEffect, useState } from 'react';
import {
  type SpeechToTextError,
  useStableCallback,
} from '@stream-io/stream-agents/react';

import { IconMicrophoneSolid } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import { useDictation } from './useDictation.js';

export type SpeechToTextButtonProps = {
  /** Called with all that was heard so far, as the person speaks. */
  readonly onTranscript: (text: string) => void;
  /** Called as the person starts dictating, before anything is heard, such as to keep what they typed. */
  readonly onStart?: (() => void) | undefined;
  /** Called when dictation fails or can't start. Logged by default. */
  readonly onError?: ((error: SpeechToTextError) => void) | undefined;
  /** The language listened for, such as `es-ES`. */
  readonly lang?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
};

/**
 * Dictation into the composer, with the browser's speech recognition: pressed, it listens, and
 * pressed again, it stops. Renders nothing in a browser without it.
 */
export const SpeechToTextButton = ({
  className,
  disabled,
  lang,
  onError,
  onStart,
  onTranscript,
}: SpeechToTextButtonProps) => {
  const { t } = useAgentTranslation();
  // Support is known only in the browser: wait for mount so server and hydration markup match.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const reportError = useStableCallback((error: SpeechToTextError) => {
    if (onError) {
      onError(error);
    } else {
      console.error(`Dictation stopped: ${error}`);
    }
  });
  const { isRecording, isSupported, start, stop } = useDictation({
    language: lang,
    onError: reportError,
    onTranscript,
  });
  if (!mounted || !isSupported) {
    return null;
  }
  const label = isRecording
    ? t('composer.dictation.stop.accessibilityLabel', 'Stop dictation')
    : t('composer.dictation.start.accessibilityLabel', 'Start dictation');
  return (
    <button
      aria-label={label}
      aria-pressed={isRecording}
      className={cx(
        'str-agents__message-composer__round-button',
        isRecording && 'str-agents__message-composer__round-button--active',
        className,
      )}
      disabled={disabled}
      onClick={
        isRecording
          ? stop
          : () => {
              onStart?.();
              start();
            }
      }
      title={label}
      type="button"
    >
      <IconMicrophoneSolid />
    </button>
  );
};
