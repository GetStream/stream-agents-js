import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  type ChatOption,
  type ComposerInputParams as CoreComposerInputParams,
  type ComposerInputTrailingParams as CoreComposerInputTrailingParams,
  isAnswering,
  statusShown,
  type TrailingComposerParams as CoreTrailingComposerParams,
  type SpeechToTextError,
  useComposerSend,
  useDictationFlow,
  useIsomorphicLayoutEffect,
  useMessageComposerState,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type ComponentType,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  IconMicrophoneSolid,
  IconPlus,
  IconSend,
  IconStopFill,
  IconWaveform,
  IconXmark,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentStrings } from '../strings.js';
import {
  type ComposerPickerParams,
  MessageComposerPickerView,
  SelectedChatOptionChip,
} from './ChatOptions.js';
import {
  type ComposerAttachment,
  MessageComposerState,
} from './MessageComposerState.js';
import { photoSources } from './photos.js';
import { DictationView } from './DictationView.js';
import { SelectedAttachmentsRow } from './SelectedAttachmentsRow.js';
import { useSpeechToText } from './useSpeechToText.js';

/** What the `LeadingComposerView` slot renders: the button before the text, which opens the picker. */
export type LeadingComposerParams = {
  /** Opens the picker, or the browser's file picker when photos are all it would offer. */
  readonly onTap: () => void;
  /** Whether the picker is open: its button then closes it, and shows so. */
  readonly expanded: boolean;
  /** Whether tapping opens the picker's menu, rather than the browser's file picker. */
  readonly opensMenu: boolean;
  readonly disabled: boolean;
};

/** What the `ComposerInputView` slot renders: the text, with what goes in and beside it. */
export type ComposerInputParams =
  CoreComposerInputParams<MessageComposerState> & {
    /**
     * Starts voice mode, offered on the main button while there is nothing to send. Without it,
     * that button is a send button, which can't be pressed until there is something to send.
     */
    readonly onStartVoice?: (() => void) | undefined;
  };

/** What the `ComposerInputTrailingView` slot renders: the controls at the end of the text. */
export type ComposerInputTrailingParams =
  CoreComposerInputTrailingParams<MessageComposerState> & {
    /** Starts dictation, where the browser can listen: undefined where it can't. */
    readonly onStartDictation?: (() => void) | undefined;
  };

/** What the `TrailingComposerView` slot renders: anything after the text. */
export type TrailingComposerParams =
  CoreTrailingComposerParams<MessageComposerState>;

/**
 * The views of a `MessageComposer`, one per slot: the counterpart of iOS's
 * `MessageComposerFactory`. Pass the slots to change as `composerFactory`; the rest are
 * `DefaultMessageComposerFactory`'s.
 */
export type MessageComposerFactory = {
  readonly LeadingComposerView: ComponentType<LeadingComposerParams>;
  readonly ComposerInputView: ComponentType<ComposerInputParams>;
  readonly ComposerInputTrailingView: ComponentType<ComposerInputTrailingParams>;
  readonly TrailingComposerView: ComponentType<TrailingComposerParams>;
  readonly ComposerPickerView: ComponentType<ComposerPickerParams>;
};

/** The button before the text: a plus that opens the picker. */
export const AddAttachmentsButton = ({
  disabled,
  expanded,
  onTap,
  opensMenu,
}: LeadingComposerParams) => {
  const strings = useAgentStrings();
  const closes = opensMenu && expanded;
  return (
    <button
      aria-expanded={opensMenu ? expanded : undefined}
      aria-haspopup={opensMenu ? 'menu' : undefined}
      aria-label={closes ? strings.close : strings.addAttachments}
      className={cx(
        'str-agents__message-composer__round-button',
        'str-agents__message-composer__add',
        closes && 'str-agents__message-composer__add--close',
      )}
      disabled={disabled}
      onClick={onTap}
      title={closes ? strings.close : strings.addAttachments}
      type="button"
    >
      {closes ? <IconXmark /> : <IconPlus />}
    </button>
  );
};

export type ComposerPrimaryButtonProps = {
  /** Whether the agent is answering: the button then stops it. */
  readonly isAnswering: boolean;
  /** Whether there is something to send. */
  readonly canSend: boolean;
  readonly onStop: () => void;
  /** Starts voice mode, offered while there is nothing to send. */
  readonly onStartVoice?: (() => void) | undefined;
  readonly disabled?: boolean | undefined;
};

/**
 * The composer's main button: stop while the agent answers, send while there is something to
 * send, and otherwise voice mode where it is offered, else a send button that can't be pressed.
 * Send submits the form around it.
 */
export const ComposerPrimaryButton = ({
  canSend,
  disabled = false,
  isAnswering: answering,
  onStartVoice,
  onStop,
}: ComposerPrimaryButtonProps) => {
  const strings = useAgentStrings();
  const className = cx(
    'str-agents__message-composer__round-button',
    'str-agents__message-composer__primary',
  );
  if (answering) {
    return (
      <button
        aria-label={strings.stopGenerating}
        className={cx(className, 'str-agents__message-composer__primary--stop')}
        onClick={onStop}
        title={strings.stopGenerating}
        type="button"
      >
        <IconStopFill />
      </button>
    );
  }
  if (!canSend && onStartVoice && !disabled) {
    return (
      <button
        aria-label={strings.startVoice}
        className={cx(
          className,
          'str-agents__message-composer__primary--voice',
        )}
        onClick={onStartVoice}
        title={strings.startVoice}
        type="button"
      >
        <IconWaveform />
      </button>
    );
  }
  return (
    <button
      aria-label={strings.send}
      className={cx(
        className,
        'str-agents__message-composer__send',
        canSend && 'str-agents__message-composer__round-button--active',
      )}
      disabled={!canSend}
      title={strings.send}
      type="submit"
    >
      <IconSend />
    </button>
  );
};

/**
 * Makes a text input as tall as its lines, measured from one line so it shrinks again too. Its
 * `max-height` in the stylesheet caps it, past which it scrolls.
 */
const fitToLines = (element: HTMLTextAreaElement) => {
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
};

/**
 * Where the person writes, as tall as its lines up to a limit, with the files they picked, the way
 * to ask they chose, and the main button: send, stop while the agent answers, or voice mode while
 * there is nothing to send. Enter sends, Shift+Enter starts a new line, and Enter while an input
 * method is still composing a character does neither.
 *
 * Its parts are laid out by the composer around it, on one line or, once there is more to show,
 * with the files above the text and the buttons below.
 */
export const MessageComposerInputView = ({
  composer,
  disabled,
  isAnswering: answering,
  onSend,
  onStartVoice,
  onStop,
  placeholder,
  trailing,
}: ComposerInputParams) => {
  const strings = useAgentStrings();
  const { attachments, selectedChatOption, text } =
    useMessageComposerState(composer);
  const input = useRef<HTMLTextAreaElement>(null);
  const canSend = !disabled && (text.trim() !== '' || attachments.length > 0);

  // Sized to its lines each time the text changes, and each time its width does, which wraps
  // them differently.
  useIsomorphicLayoutEffect(() => {
    if (input.current) {
      fitToLines(input.current);
    }
  }, [text]);
  useEffect(() => {
    const element = input.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) {
        width = element.clientWidth;
        fitToLines(element);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    onSend();
  };

  return (
    <div className="str-agents__message-composer__input">
      <SelectedAttachmentsRow
        attachments={attachments}
        onRemove={(id) => composer.removeAttachment(id)}
      />
      {selectedChatOption && (
        <div className="str-agents__message-composer__chips">
          <SelectedChatOptionChip
            onRemove={() => composer.selectChatOption(undefined)}
            option={selectedChatOption}
          />
        </div>
      )}
      <textarea
        aria-label={strings.composerInput}
        autoComplete="off"
        className="str-agents__message-composer__text-input"
        disabled={disabled}
        name="message"
        onChange={(event) => composer.setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        ref={input}
        rows={1}
        value={text}
      />
      <div className="str-agents__message-composer__actions">
        {trailing}
        <ComposerPrimaryButton
          canSend={canSend}
          disabled={disabled}
          isAnswering={answering}
          onStartVoice={onStartVoice}
          onStop={onStop}
        />
      </div>
    </div>
  );
};

/** The dictation button, where the browser can listen: it turns the composer to dictation. */
export const ComposerDictationButton = ({
  disabled,
  onStartDictation,
}: ComposerInputTrailingParams) => {
  const strings = useAgentStrings();
  if (!onStartDictation) {
    return null;
  }
  return (
    <button
      aria-label={strings.startDictation}
      className="str-agents__message-composer__round-button"
      disabled={disabled}
      onClick={onStartDictation}
      title={strings.startDictation}
      type="button"
    >
      <IconMicrophoneSolid />
    </button>
  );
};

const Nothing = () => null;

// Defaults that name their views when they render: see DefaultAgentSessionComponentFactory.
/** The views a `MessageComposer` shows unless told otherwise. */
export const DefaultMessageComposerFactory: MessageComposerFactory =
  Object.freeze({
    LeadingComposerView: (props: LeadingComposerParams) => (
      <AddAttachmentsButton {...props} />
    ),
    ComposerInputView: (props: ComposerInputParams) => (
      <MessageComposerInputView {...props} />
    ),
    ComposerInputTrailingView: (props: ComposerInputTrailingParams) => (
      <ComposerDictationButton {...props} />
    ),
    TrailingComposerView: Nothing,
    ComposerPickerView: (props: ComposerPickerParams) => (
      <MessageComposerPickerView {...props} />
    ),
  });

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
  /** The hint in the empty text. `strings.composerPlaceholder` by default. */
  readonly placeholder?: string | undefined;
  /** Whether the person can add photos. True by default. */
  readonly enableAttachments?: boolean | undefined;
  /** Whether the person can dictate, where the browser can listen. True by default. */
  readonly enableVoiceDictation?: boolean | undefined;
  /** The language dictation listens for, such as `es-ES`. The page's, else `en-US`, by default. */
  readonly dictationLang?: string | undefined;
  /**
   * Starts voice mode: given, the main button offers it while there is nothing to send, as a
   * waveform. Voice and text share the conversation, so what is said there shows here.
   */
  readonly onStartVoice?: (() => void) | undefined;
  /**
   * The ways to ask the picker offers, such as `thinkHarderChatOption(strings)`. Unless given,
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

const COARSE_POINTER = '(pointer: coarse)';

const subscribeToPointer = (onChange: () => void) => {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return () => undefined;
  }
  const query = window.matchMedia(COARSE_POINTER);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/** Whether the main pointer is a finger, as on a phone, whose browser can take a photo. */
const useCoarsePointer = () =>
  useSyncExternalStore(
    subscribeToPointer,
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(COARSE_POINTER).matches,
    () => false,
  );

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
 * a narrow composer), then puts the files above the text and the buttons below it. Dictating
 * turns it into cancel, the microphone's level, stop and send, and what was said goes into the
 * text once dictation stops.
 */
export const MessageComposer = ({
  chatOptions,
  className,
  composerFactory,
  composerState,
  dictationLang,
  disabled = false,
  enableAttachments = true,
  enableVoiceDictation = true,
  onStartVoice,
  placeholder,
  state,
}: MessageComposerProps) => {
  const strings = useAgentStrings();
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
  const speech = useSpeechToText({
    continuous: true,
    lang: dictationLang,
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

  const addFiles = (input: HTMLInputElement) => {
    composer.addFiles(input.files ?? []);
    // So the same file can be picked again.
    input.value = '';
  };

  return (
    <form
      className={cx('str-agents__message-composer__form', className)}
      data-layout={dictation.phase === 'idle' && stacked ? 'stacked' : 'inline'}
      onSubmit={onSubmit}
      ref={form}
    >
      {denied && (
        <div className="str-agents__message-composer__notice" role="alert">
          <span>{strings.speechRecognitionDenied}</span>
          <button
            aria-label={strings.dismiss}
            className="str-agents__message-composer__notice-dismiss"
            onClick={() => flow.dismissError()}
            title={strings.dismiss}
            type="button"
          >
            <IconXmark />
          </button>
        </div>
      )}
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
            speech.abort();
          }}
          onSend={() => {
            flow.send();
            speech.stop();
          }}
          onStop={() => {
            flow.stop();
            speech.stop();
          }}
          phase={dictation.phase}
        />
      ) : (
        <>
          {hasPicker && (
            <div className="str-agents__chat-options">
              <LeadingComposerView
                disabled={disabled}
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
                enableAttachments={enableAttachments}
                onPickPhotos={pickPhotos}
                onTakePhoto={camera ? takePhoto : undefined}
              />
            </div>
          )}
          <ComposerInputView
            composer={composer}
            disabled={disabled}
            isAnswering={answering}
            onSend={send}
            onStartVoice={onStartVoice}
            onStop={() => state.interrupt()}
            placeholder={placeholder ?? strings.composerPlaceholder}
            trailing={
              enableVoiceDictation ? (
                <ComposerInputTrailingView
                  composer={composer}
                  disabled={disabled}
                  onStartDictation={
                    canDictate ? () => speech.start() : undefined
                  }
                />
              ) : null
            }
          />
        </>
      )}
      <div className="str-agents__message-composer__trailing">
        <TrailingComposerView composer={composer} />
      </div>
    </form>
  );
};
