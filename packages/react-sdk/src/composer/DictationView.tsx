import type { DictationPhase } from '@stream-io/stream-agents/react';

import { IconLoading, IconSend, IconStopCircle, IconXmark } from '../icons.js';
import { useAgentTranslation } from '../i18n/index.js';
import { VoiceWaveform } from './VoiceWaveform.js';

export type DictationViewProps = {
  /** Whether the person is speaking, or what they said is being written out. */
  readonly phase: Exclude<DictationPhase, 'idle'>;
  /**
   * The microphone's level, for the waveform: from 0 to 1, read once a frame, or `null` while it
   * isn't listening. React Native's is a shared value, read the same way.
   */
  readonly level: () => number | null;
  /** Stops listening and drops what was said, keeping what was typed before. */
  readonly onCancel: () => void;
  /** Stops listening and puts what was said into the text, to read over before sending. */
  readonly onStop: () => void;
  /** Stops listening and asks what was said, once the last of it is written out. */
  readonly onSend: () => void;
};

/**
 * The composer while the person dictates: cancel, the microphone's level as a waveform, stop and
 * send. Once they stop, it says it is writing out what they said until the text is in. Escape
 * cancels, as the cancel button does.
 */
export const DictationView = ({
  level,
  onCancel,
  onSend,
  onStop,
  phase,
}: DictationViewProps) => {
  const { t } = useAgentTranslation();
  const dictating = phase === 'dictating';
  return (
    <div
      className="str-agents__dictation"
      data-phase={phase}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <button
        aria-label={t(
          'composer.dictation.cancel.accessibilityLabel',
          'Cancel dictation',
        )}
        className="str-agents__message-composer__round-button str-agents__dictation__cancel"
        onClick={onCancel}
        title={t(
          'composer.dictation.cancel.accessibilityLabel',
          'Cancel dictation',
        )}
        type="button"
      >
        <IconXmark />
      </button>
      {dictating ? (
        <>
          <VoiceWaveform
            className="str-agents__dictation__waveform"
            level={level}
          />
          <button
            aria-label={t(
              'composer.dictation.stop.accessibilityLabel',
              'Stop dictation',
            )}
            className="str-agents__message-composer__round-button str-agents__dictation__stop"
            onClick={onStop}
            title={t(
              'composer.dictation.stop.accessibilityLabel',
              'Stop dictation',
            )}
            type="button"
          >
            <IconStopCircle />
          </button>
        </>
      ) : (
        <span className="str-agents__dictation__status" role="status">
          <IconLoading className="str-agents__dictation__spinner" />
          {t('composer.dictation.transcribing.label', 'Transcribing…')}
        </span>
      )}
      <button
        aria-label={t('composer.send.accessibilityLabel', 'Send')}
        className="str-agents__message-composer__round-button str-agents__message-composer__primary"
        disabled={!dictating}
        onClick={onSend}
        title={t('composer.send.accessibilityLabel', 'Send')}
        type="button"
      >
        <IconSend />
      </button>
    </div>
  );
};
