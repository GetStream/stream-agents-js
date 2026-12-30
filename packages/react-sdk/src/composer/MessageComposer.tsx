import type {
  AgentSessionState,
  VoiceCallsValue,
} from '@stream-io/stream-agents/chat';
import {
  type ChatOption,
  isAnswering,
  type SpeechToTextError,
  statusShown,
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
import {
  attachmentSources,
  DOCUMENTS,
  fitting,
  isPicture,
  MAX_FILE_MEGABYTES,
  PICTURES,
  type Refusal,
} from './files.js';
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
   * Whether the person can add photos and files: from the picker, by pasting them, or by dropping
   * them anywhere on the page. True by default.
   */
  readonly enableAttachments?: boolean | undefined;
  /**
   * Whether they can add a file for the agent to read beside photos: one PDF or Word document per
   * question, up to 8 MB. Turn it off where the router takes none, such as for a guest, whose
   * token may not send files, or a speech-to-speech agent. True by default.
   */
  readonly enableFiles?: boolean | undefined;
  /**
   * The most photos and files one question takes. Those picked past it are left out. No limit by
   * default.
   */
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

const liveSelector = ({ isLive }: VoiceCallsValue) => ({ isLive });

const sourcesOf = (attachments: readonly ComposerAttachment[]) =>
  attachmentSources(attachments.map(({ file }) => file));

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
 * they write, trimmed, with the photos and the file they picked and the reasoning effort of the
 * way to ask they chose, and while the agent answers its main button stops it. With
 * `onStartVoice`, the main button starts voice mode while there is nothing to send.
 *
 * It sits on one line until there is more to show (files, a second line of text, or any text in
 * a narrow composer), then puts the files above the text and the buttons below it. Photos, and
 * one PDF or Word file, can be picked, pasted into the text or dropped on the composer, up to
 * `maxAttachments`; it says why it left one out. Dictating turns it into cancel, the
 * microphone's level, stop and send, and what was said goes into the text once dictation stops.
 * Escape in the empty text lets go of the composer.
 */
export const MessageComposer = ({
  chatOptions,
  className,
  composerFactory,
  composerState,
  dictationLanguage,
  disabled = false,
  enableAttachments = true,
  enableFiles = true,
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
  const ask = useComposerSend(state, composer, sourcesOf, disabled);
  const [refusal, setRefusal] = useState<Refusal>();
  const send = () => {
    setRefusal(undefined);
    ask();
  };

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
  // The microphone is the call's while one is up. What was dictated until then is kept.
  const { isLive } = useStateStore(state.voiceCalls, liveSelector);
  const stopDictation = useStableCallback(() => {
    flow.stop();
    speech.stop();
  });
  const isDictating = dictation.phase === 'dictating';
  useEffect(() => {
    if (isLive && isDictating) {
      stopDictation();
    }
  }, [isDictating, isLive, stopDictation]);
  const canDictate =
    enableVoiceDictation && mounted && speech.isSupported && !disabled;
  const denied =
    dictation.error !== undefined && DENIED_ERRORS.includes(dictation.error);

  // The button pressed goes away as dictation starts, stops or ends: focus moves on to what
  // replaced it (stop while dictating, cancel while transcribing, the text after), unless the
  // person has moved it out of the composer meanwhile.
  const microphoneLevel = useMicrophoneLevel(isDictating);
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

  // One picker for photos and files alike, which offers what it is opened for.
  const pick = (accept: string) => {
    const input = fileInput.current;
    if (input) {
      input.accept = accept;
      input.multiple = accept !== DOCUMENTS;
      input.click();
    }
  };
  const pickPhotos = () => pick(PICTURES);
  // One file goes with a question: with it picked, only photos can be added.
  const hasFile = attachments.some(({ file }) => !isPicture(file));
  const takesFile = enableFiles && !hasFile;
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

  // Only what the agent can take goes with a question, and no more than it takes: the composer
  // says why it left something out, until there is room for it.
  const full =
    maxAttachments !== undefined && attachments.length >= maxAttachments;
  if (
    (refusal?.reason === 'count' && !full) ||
    (refusal?.reason === 'file' && !hasFile)
  ) {
    setRefusal(undefined);
  }
  const refusalText = (refused: Refusal) => {
    switch (refused.reason) {
      case 'count':
        return t('composer.attachments.leftOut.error', {
          count: maxAttachments ?? 0,
          defaultValue_one: 'Only one attachment can go with a message.',
          defaultValue_other:
            'Only {{ count }} attachments can go with a message. The rest were left out.',
        });
      case 'file':
        return t(
          'composer.files.onlyOne.error',
          'Only one PDF or Word file can go with a message.',
        );
      case 'size':
        return t(
          'composer.files.tooLarge.error',
          '{{ name }} is too large. A file can be up to {{ megabytes }} MB.',
          { megabytes: MAX_FILE_MEGABYTES, name: refused.name },
        );
      case 'kind':
        return enableFiles
          ? t(
              'composer.files.unsupported.error',
              'Only photos, PDF and Word files can be added.',
            )
          : t('composer.photos.unsupported.error', 'Only photos can be added.');
    }
  };
  const failedCount =
    conversionFailureCount ??
    attachments.filter((attachment) => attachment.status === 'failed').length;
  const addFiles = (picked: Iterable<File>) => {
    const { files, refusal: refused } = fitting(
      picked,
      composer.getSnapshot().attachments.map(({ file }) => file),
      { enableFiles, maxAttachments },
    );
    composer.addFiles(files);
    setRefusal(refused);
  };
  const addPicked = (input: HTMLInputElement) => {
    addFiles(input.files ?? []);
    // So the same file can be picked again.
    input.value = '';
  };
  const acceptsDrops =
    enableAttachments && !disabled && dictation.phase === 'idle';
  // Files pasted into the text are added; pasted text, but for the files' own names, goes in
  // as text.
  const onPaste = (event: ClipboardEvent<HTMLFormElement>) => {
    const files = [...(event.clipboardData?.files ?? [])];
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
    addFiles(files);
  };
  // Files dragged over the page: the composer shows it will take them, and adds those dropped
  // that it takes. Another composer, a place of the app's own for files, and a dialog over the
  // page keep what is dropped on them.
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
      addFiles(event.dataTransfer.files);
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
          text={
            hasFile
              ? t('composer.attachments.failed.error', {
                  count: failedCount,
                  defaultValue_one: 'One attachment could not be added.',
                  defaultValue_other:
                    '{{ count }} attachments could not be added.',
                })
              : t('composer.photos.failed.error', {
                  count: failedCount,
                  defaultValue_one: 'One photo could not be added.',
                  defaultValue_other: '{{ count }} photos could not be added.',
                })
          }
        />
      ) : refusal ? (
        <ComposerNotice
          onDismiss={() => setRefusal(undefined)}
          text={refusalText(refusal)}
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
          aria-hidden
          className="str-agents__message-composer__file-input"
          disabled={disabled}
          onChange={(event) => addPicked(event.currentTarget)}
          ref={fileInput}
          style={hiddenFileInput}
          tabIndex={-1}
          type="file"
        />
      )}
      {camera && (
        <input
          accept={PICTURES}
          aria-hidden
          capture="environment"
          className="str-agents__message-composer__file-input"
          disabled={disabled}
          onChange={(event) => addPicked(event.currentTarget)}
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
          onStop={stopDictation}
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
                  // With attachments all it offers, there is nothing to pick once no more fit.
                  disabled={disabled || (full && offered.length === 0)}
                  expanded={pickerShown}
                  onTap={() =>
                    opensMenu
                      ? composer.setPickerShown(!pickerShown)
                      : pick(takesFile ? `${PICTURES},${DOCUMENTS}` : PICTURES)
                  }
                  opensMenu={opensMenu}
                />
                <ComposerPickerView
                  composer={composer}
                  enableAttachments={enableAttachments && !full}
                  onPickFiles={
                    enableAttachments && takesFile && !full
                      ? () => pick(DOCUMENTS)
                      : undefined
                  }
                  onPickPhotos={pickPhotos}
                  onTakePhoto={camera && !full ? takePhoto : undefined}
                />
              </div>
            ) : null
          }
          onSend={send}
          isVoiceDisabled={isLive}
          onStartVoice={onStartVoice}
          onStop={() => state.interrupt()}
          placeholder={
            placeholder ?? t('composer.input.placeholder', 'Ask anything')
          }
          trailing={
            enableVoiceDictation ? (
              <ComposerInputTrailingView
                composer={composer}
                disabled={disabled || isLive}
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
