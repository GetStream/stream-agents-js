import {
  type ReactElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { useAgentTranslation } from '../i18n/index.js';
import { IconMicrophone } from '../icons.js';
import { useModalDialog } from '../internal/useModalDialog.js';
import { askForMicrophone, isMicrophoneUndecided } from './microphone.js';

export type VoicePermissionOptions = {
  /** Who the person is about to talk to. "Assistant" by default. */
  readonly title?: string | undefined;
};

export type VoicePermission = {
  /**
   * Asks for the microphone before a call, where it was not decided yet: the dialog says what it
   * is for, and its Continue shows the browser's question. Resolves whether to go on to the call:
   * `false` once the person said no. A microphone refused earlier goes on, and `VoiceView` then
   * says that the call needs it.
   */
  readonly ensure: () => Promise<boolean>;
  /** The dialog, while it asks. Render it anywhere: it shows over the page. */
  readonly dialog: ReactElement;
};

type Answer = (isAllowed: boolean) => void;

/**
 * Asks for the microphone over the chat, before the call's screen opens.
 *
 * ```tsx
 * const { dialog, ensure } = useVoicePermission();
 * const startVoice = async () => {
 *   if (await ensure()) setCallShown(true);
 * };
 * ```
 */
export const useVoicePermission = ({
  title,
}: VoicePermissionOptions = {}): VoicePermission => {
  const [answer, setAnswer] = useState<Answer>();
  const isBusy = useRef(false);
  const waiting = useRef<Answer | undefined>(undefined);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      waiting.current?.(false);
    };
  }, []);

  const ensure = useCallback(async () => {
    if (isBusy.current) {
      return false;
    }
    isBusy.current = true;
    try {
      if (!(await isMicrophoneUndecided())) {
        return true;
      }
      if (isGone.current) {
        return false;
      }
      return await new Promise<boolean>((resolve) => {
        waiting.current = resolve;
        setAnswer(() => resolve);
      });
    } finally {
      waiting.current = undefined;
      isBusy.current = false;
      setAnswer(undefined);
    }
  }, []);

  const dialog = (
    <>{answer && <VoicePermissionDialog onAnswer={answer} title={title} />}</>
  );
  return { dialog, ensure };
};

const VoicePermissionDialog = ({
  onAnswer,
  title,
}: VoicePermissionOptions & { readonly onAnswer: Answer }) => {
  const { t } = useAgentTranslation();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const [isAsking, setIsAsking] = useState(false);
  const cancel = () => onAnswer(false);
  useModalDialog(dialog, first, cancel);
  return (
    <dialog
      aria-describedby={`${id}description`}
      aria-labelledby={`${id}title`}
      className="str-agents str-agents__voice-permission"
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Its own: around it, Escape can close more than the dialog.
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
      ref={dialog}
      role="alertdialog"
      // A press on its text keeps focus, and so the keys, in it.
      tabIndex={-1}
    >
      <IconMicrophone />
      <h2 id={`${id}title`}>
        {t('voice.permission.title', 'Talk to {{ name }}', {
          name: title ?? t('voice.call.assistant.title', 'Assistant'),
        })}
      </h2>
      <p id={`${id}description`}>
        {t(
          'voice.permission.description',
          'Allow microphone access so the agent can hear you. Audio is only used during the call.',
        )}
      </p>
      <button
        className="str-agents__button str-agents__button--primary"
        disabled={isAsking}
        onClick={() => {
          setIsAsking(true);
          void askForMicrophone().then(onAnswer);
        }}
        ref={first}
        type="button"
      >
        {t('voice.permission.continue.label', 'Continue')}
      </button>
      <button
        className="str-agents__button str-agents__button--secondary"
        onClick={cancel}
        type="button"
      >
        {t('voice.permission.notNow.label', 'Not now')}
      </button>
    </dialog>
  );
};
