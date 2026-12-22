import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type ChatOption,
  isAnswering,
  statusShown,
  type SpeechToTextError,
  useComposerSend,
  useDictationFlow,
  useIsomorphicLayoutEffect,
  useMessageComposerState,
  useStableCallback,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type ClipboardEvent,
  type CSSProperties,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';
import {
  type ComposerAttachment,
  MessageComposerState,
} from './MessageComposerState.js';
import { photoSources } from './photos.js';
import { useMicrophoneLevel } from '../internal/useMicrophoneLevel.js';
import { DictationView } from './DictationView.js';
import { useDictation } from './useDictation.js';
import { DefaultMessageComposerFactory } from './composer-factory/defaults.js';
import type { MessageComposerFactory } from './composer-factory/types.js';
import { ComposerNotice } from './ComposerNotice.js';
import { useCoarsePointer } from '../internal/useCoarsePointer.js';

export type MessageComposerProps = {
  /** The conversation the person writes in. */
  readonly state: AgentSessionState;
  /**
   * What the person is writing, such as to fill it from outside or keep a draft across screens.
   * The composer keeps its own by default.
   */
  readonly composerState?: MessageComposerState | undefined;
  /** The composer's views to change. The rest are `DefaultMessageComposerFactory`'s. */
  readonly composerFactory?: Partial<MessageComposerFactory> | undefined;
  /** The hint in the empty text. "Ask anything", in the language shown, by default. */
  readonly placeholder?: string | undefined;
  /**
   * Whether the person can add photos: from the picker, by pasting them, or by dropping them
   * anywhere on the page. True by default.
   */
  readonly enableAttachments?: boolean | undefined;
  /** The most photos one question takes. Those picked past it are left out. No limit by default. */
  readonly maxAttachments?: number | undefined;
  /** Whether the person can dictate, where the browser can listen. True by default. */
  readonly enableVoiceDictation?: boolean | undefined;
  /** The language dictation listens for, such as `es-ES`. The page's, else `en-US`, by default. */
  readonly dictationLanguage?: string | undefined;
  /**
   * Starts voice mode: given, the main button offers it while there is nothing to send, as a
   * waveform. Voice and text share the conversation, so what is said there shows here.
   */
  readonly onStartVoice?: (() => void) | undefined;
  /**
   * The ways to ask the picker offers, such as `thinkHarderChatOption(t)`. Unless given,
   * those of `composerState`, which has none of its own.
   */
  readonly chatOptions?: readonly ChatOption[] | undefined;
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
};

const filesAsPhotos = (attachments: readonly ComposerAttachment[]) =>
  photoSources(attachments.map(({ file }) => file));

// Visually hidden but still in the page: the leading button opens it.
const hiddenFileInput: CSSProperties = {
  border: 0,
  clip: 'rect(0, 0, 0, 0)',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  padding: 0,
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: '1px',
};

/** Below this width, in pixels, the composer puts its buttons under the text once there is any. */
const NARROW_WIDTH = 480;

// Errors that need no word: dictation cancelled, or nothing said.
const QUIET_ERRORS: readonly SpeechToTextError[] = ['aborted', 'no-speech'];

const DENIED_ERRORS: readonly SpeechToTextError[] = [
  'not-allowed',
  'service-not-allowed',
];

/**
 * Where the person writes to the agent: the counterpart of iOS's `MessageComposer`. It asks what
 * they write, trimmed, with the photos they picked and the reasoning effort of the way to ask they
 * chose, and while the agent answers its main button stops it. With `onStartVoice`, the main
 * button starts voice mode while there is nothing to send.
 *
 * It sits on one line until there is more to show (files, a second line of text, or any text in
 * a narrow composer), then puts the files above the text and the buttons below it. Photos can be
 * picked, pasted into the text or dropped on the composer, up to `maxAttachments`. Dictating
 * turns it into cancel, the microphone's level, stop and send, and what was said goes into the
 * text once dictation stops. Escape in the empty text lets go of the composer.
 */
export const MessageComposer = ({
  chatOptions,
  className,
  composerFactory,
  composerState,
  dictationLanguage,
  disabled = false,
  enableAttachments = true,
  enableVoiceDictation = true,
  maxAttachments,
  onStartVoice,
  placeholder,
  state,
}: MessageComposerProps) => {
  const { t } = useAgentTranslation();
  const [own] = useState(() => new MessageComposerState());
  const composer = composerState ?? own;
  const factory = useMemo(
    () =>
      composerFactory
        ? { ...DefaultMessageComposerFactory, ...composerFactory }
        : DefaultMessageComposerFactory,
    [composerFactory],
  );
  const { status } = useStateStore(state.state, statusShown);
  const answering = isAnswering(status);
  const {
    attachments,
    chatOptions: offered,
    conversionFailureCount,
    pickerShown,
    text,
  } = useMessageComposerState(composer);
  const form = useRef<HTMLFormElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const coarsePointer = useCoarsePointer();
  const camera = enableAttachments && coarsePointer;

  useIsomorphicLayoutEffect(() => {
    if (chatOptions) {
      composer.setChatOptions(chatOptions);
    }
  }, [chatOptions, composer]);

  // Photos are shrunk before they are sent. Enter while the agent answers doesn't send: the send
  // button is a stop button meanwhile.
  const send = useComposerSend(state, composer, filesAsPhotos, disabled);

  // Dictation: what is said goes into the text once it stops, or is asked at once on send.
  const { flow, value: dictation } = useDictationFlow(composer, send);
  const speech = useDictation({
    continuous: true,
    language: dictationLanguage,
    onEnd: () => flow.ended(),
    onError: (error) => {
      flow.failed(error);
      if (!QUIET_ERRORS.includes(error) && !DENIED_ERRORS.includes(error)) {
        console.error(`Dictation stopped: ${error}`);
      }
    },
    onStart: () => flow.started(),
    onTranscript: (heard) => flow.heard(heard),
  });
  // Support is known only in the browser: wait for mount so server and hydration markup match.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const canDictate =
    enableVoiceDictation && mounted && speech.isSupported && !disabled;
  const denied =
    dictation.error !== undefined && DENIED_ERRORS.includes(dictation.error);

  // The button pressed goes away as dictation starts, stops or ends: focus moves on to what
  // replaced it (stop while dictating, cancel while transcribing, the text after), unless the
  // person has moved it out of the composer meanwhile.
  const microphoneLevel = useMicrophoneLevel(dictation.phase === 'dictating');
  const shownPhase = useRef(dictation.phase);
  useIsomorphicLayoutEffect(() => {
    if (shownPhase.current === dictation.phase) {
      return;
    }
    shownPhase.current = dictation.phase;
    const element = form.current;
    const active = document.activeElement;
    if (
      !element ||
      (active && active !== document.body && !element.contains(active))
    ) {
      return;
    }
    const next =
      dictation.phase === 'idle'
        ? 'textarea'
        : dictation.phase === 'dictating'
          ? '.str-agents__dictation__stop'
          : '.str-agents__dictation__cancel';
    element.querySelector<HTMLElement>(next)?.focus();
  }, [dictation.phase]);

  // On one line, or the text across the composer with the buttons below it.
  const [narrow, setNarrow] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  useEffect(() => {
    const element = form.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() =>
      setNarrow(element.clientWidth > 0 && element.clientWidth < NARROW_WIDTH),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Once the text runs to a second line it stays across the composer until it is emptied, rather
  // than going back to one line as the wider text fits again.
  useIsomorphicLayoutEffect(() => {
    if (text === '') {
      setWrapped(false);
      return;
    }
    const input = form.current?.querySelector<HTMLTextAreaElement>(
      '.str-agents__message-composer__text-input',
    );
    if (!input || typeof getComputedStyle === 'undefined') {
      return;
    }
    const style = getComputedStyle(input);
    const line = parseFloat(style.lineHeight);
    const padding =
      (parseFloat(style.paddingTop) || 0) +
      (parseFloat(style.paddingBottom) || 0);
    if (line > 0 && input.scrollHeight - padding > line * 1.5) {
      setWrapped(true);
    }
  }, [text]);
  const stacked =
    attachments.length > 0 ||
    text.includes('\n') ||
    (text !== '' && (narrow || wrapped));

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  const pickPhotos = () => fileInput.current?.click();
  const takePhoto = () => cameraInput.current?.click();
  const hasPicker = enableAttachments || offered.length > 0;
  const opensMenu = offered.length > 0 || camera;
  const {
    ComposerInputTrailingView,
    ComposerInputView,
    ComposerPickerView,
    LeadingComposerView,
    TrailingComposerView,
  } = factory;

  // Only pictures go with a question, and no more of them than it takes: the composer says so
  // when some were left out.
  const [leftOut, setLeftOut] = useState(false);
  const full =
    maxAttachments !== undefined && attachments.length >= maxAttachments;
  if (leftOut && !full) {
    setLeftOut(false);
  }
  const failedCount =
    conversionFailureCount ??
    attachments.filter((attachment) => attachment.status === 'failed').length;
  const addPhotos = (files: Iterable<File>) => {
    const room =
      maxAttachments === undefined
        ? Infinity
        : Math.max(
            0,
            maxAttachments - composer.getSnapshot().attachments.length,
          );
    const photos = [...files].filter((file) => file.type.startsWith('image/'));
    composer.addFiles(photos.slice(0, room));
    if (photos.length > room) {
      setLeftOut(true);
    }
  };
  const addFiles = (input: HTMLInputElement) => {
    addPhotos(input.files ?? []);
    // So the same file can be picked again.
    input.value = '';
  };
  const acceptsDrops =
    enableAttachments && !disabled && dictation.phase === 'idle';
  // Pictures pasted into the text are added; pasted text, but for the files' own names, goes in
  // as text.
  const onPaste = (event: ClipboardEvent<HTMLFormElement>) => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith('image/'),
    );
    if (!acceptsDrops || !files.length) {
      return;
    }
    // A file copied in a file manager comes with its name as text, which is no text to keep.
    const names = new Set(files.map(({ name }) => name));
    const onlyNames = event.clipboardData
      .getData('text/plain')
      .split(/[\r\n]+/)
      .every((line) => !line.trim() || names.has(line.trim()));
    if (onlyNames) {
      event.preventDefault();
    }
    addPhotos(files);
  };
  // Files dragged over the page: the composer shows it will take them, and adds the pictures
  // dropped. Another composer, a place of the app's own for files, and a dialog over the page keep
  // what is dropped on them.
  const [dragging, setDragging] = useState(false);
  const takesDrop = (event: globalThis.DragEvent) => {
    const element = form.current;
    const over = event.target instanceof Element ? event.target : undefined;
    const taker = over?.closest('.str-agents__message-composer__form, dialog');
    return (
      acceptsDrops &&
      !event.defaultPrevented &&
      !!event.dataTransfer &&
      [...event.dataTransfer.types].includes('Files') &&
      !!element &&
      (!taker || taker.contains(element))
    );
  };
  const onDragOver = useStableCallback((event: globalThis.DragEvent) => {
    const takes = takesDrop(event);
    if (takes && event.dataTransfer) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }
    setDragging(takes);
  });
  const onDragLeave = useStableCallback((event: globalThis.DragEvent) => {
    // Out of the window, rather than on to another element of it.
    if (!event.relatedTarget) {
      setDragging(false);
    }
  });
  const onDrop = useStableCallback((event: globalThis.DragEvent) => {
    setDragging(false);
    if (takesDrop(event) && event.dataTransfer) {
      event.preventDefault();
      addPhotos(event.dataTransfer.files);
    }
  });
  useEffect(() => {
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [onDragLeave, onDragOver, onDrop]);

  // Back from dictation to the text: the text fades in over it. Worked out as it renders, so the
  // text is never painted whole before it fades in.
  const [swap, setSwap] = useState(false);
  const [lastPhase, setLastPhase] = useState(dictation.phase);
  if (lastPhase !== dictation.phase) {
    setLastPhase(dictation.phase);
    setSwap(lastPhase !== 'idle' && dictation.phase === 'idle');
  }
  useEffect(() => {
    if (!swap) {
      return undefined;
    }
    const timer = setTimeout(() => setSwap(false), 200);
    return () => clearTimeout(timer);
  }, [swap]);

  return (
    <form
      className={cx('str-agents__message-composer__form', className)}
      data-dragging={dragging ? '' : undefined}
      data-layout={dictation.phase === 'idle' && stacked ? 'stacked' : 'inline'}
      data-swap={swap ? '' : undefined}
      onPaste={onPaste}
      onSubmit={onSubmit}
      ref={form}
    >
      {denied && (
        <ComposerNotice
          onDismiss={() => flow.dismissError()}
          text={t(
            'composer.dictation.deniedBrowser.error',
            "Speech recognition isn't allowed. Check the browser's permissions.",
          )}
        />
      )}
      {failedCount > 0 ? (
        <ComposerNotice
          text={t('composer.photos.failed.error', {
            count: failedCount,
            defaultValue_one: 'One photo could not be added.',
            defaultValue_other: '{{ count }} photos could not be added.',
          })}
        />
      ) : leftOut && maxAttachments !== undefined ? (
        <ComposerNotice
          onDismiss={() => setLeftOut(false)}
          text={t('composer.attachments.leftOut.error', {
            count: maxAttachments,
            defaultValue_one: 'Only one photo can go with a message.',
            defaultValue_other:
              'Only {{ count }} photos can go with a message. The rest were left out.',
          })}
        />
      ) : full ? (
        <ComposerNotice
          text={t(
            'composer.attachments.limitReached.error',
            'Remove an attachment to add another.',
          )}
        />
      ) : null}
      {enableAttachments && (
        <input
          accept="image/*"
          aria-hidden
          className="str-agents__message-composer__file-input"
          disabled={disabled}
          multiple
          onChange={(event) => addFiles(event.currentTarget)}
          ref={fileInput}
          style={hiddenFileInput}
          tabIndex={-1}
          type="file"
        />
      )}
      {camera && (
        <input
          accept="image/*"
          aria-hidden
          capture="environment"
          className="str-agents__message-composer__file-input"
          disabled={disabled}
          onChange={(event) => addFiles(event.currentTarget)}
          ref={cameraInput}
          style={hiddenFileInput}
          tabIndex={-1}
          type="file"
        />
      )}
      {dictation.phase !== 'idle' ? (
        <DictationView
          onCancel={() => {
            flow.cancel();
            speech.cancel();
          }}
          onSend={() => {
            flow.send();
            speech.stop();
          }}
          onStop={() => {
            flow.stop();
            speech.stop();
          }}
          level={microphoneLevel}
          phase={dictation.phase}
        />
      ) : (
        <ComposerInputView
          composer={composer}
          disabled={disabled}
          isAnswering={answering}
          leading={
            hasPicker ? (
              <div className="str-agents__chat-options">
                <LeadingComposerView
                  // With photos all it offers, there is nothing to pick once no more fit.
                  disabled={disabled || (full && offered.length === 0)}
                  expanded={pickerShown}
                  onTap={() =>
                    opensMenu
                      ? composer.setPickerShown(!pickerShown)
                      : pickPhotos()
                  }
                  opensMenu={opensMenu}
                />
                <ComposerPickerView
                  composer={composer}
                  enableAttachments={enableAttachments && !full}
                  onPickPhotos={pickPhotos}
                  onTakePhoto={camera && !full ? takePhoto : undefined}
                />
              </div>
            ) : null
          }
          onSend={send}
          onStartVoice={onStartVoice}
          onStop={() => state.interrupt()}
          placeholder={
            placeholder ?? t('composer.input.placeholder', 'Ask anything')
          }
          trailing={
            enableVoiceDictation ? (
              <ComposerInputTrailingView
                composer={composer}
                disabled={disabled}
                onStartDictation={canDictate ? () => speech.start() : undefined}
              />
            ) : null
          }
        />
      )}
      <div className="str-agents__message-composer__trailing">
        <TrailingComposerView composer={composer} />
      </div>
    </form>
  );
};
