import {
  useIsomorphicLayoutEffect,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useAgentTranslation } from '../i18n/index.js';
import { EASE_OUT } from '../internal/motion.js';
import { prefersReducedMotion } from '../internal/utils.js';
import { SelectedChatOptionChip } from './chat-options/SelectedChatOptionChip.js';
import type {
  ComposerAttachment,
  MessageComposerState,
} from './MessageComposerState.js';
import { SelectedAttachmentsRow } from './SelectedAttachmentsRow.js';
import type { ComposerInputParams } from './composer-factory/types.js';
import { ComposerPrimaryButton } from './ComposerButtons.js';
import { useCoarsePointer } from '../internal/useCoarsePointer.js';

/** How long the text takes to grow to another line. */
const GROW_MS = 160;

/**
 * Makes a text input as tall as its lines, measured from one line so it shrinks again too. Its
 * `max-height` in the stylesheet caps it, past which it scrolls. It grows smoothly, and shrinks at
 * once.
 */
const fitToLines = (
  element: HTMLTextAreaElement,
  growing: { current: Animation | undefined },
) => {
  const from = element.offsetHeight;
  growing.current?.cancel();
  growing.current = undefined;
  element.style.height = 'auto';
  element.style.height = `${element.scrollHeight}px`;
  const to = element.offsetHeight;
  if (
    from > 0 &&
    to > from &&
    typeof element.animate === 'function' &&
    !prefersReducedMotion()
  ) {
    growing.current = element.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration: GROW_MS, easing: EASE_OUT },
    );
  }
};

/**
 * Marks each picture picked that can't be read as `failed`, once: it can't be sent, and holds the
 * question until it is removed.
 */
const useUnreadablePictures = (
  composer: MessageComposerState,
  attachments: readonly ComposerAttachment[],
) => {
  const checked = useRef(new Set<string>());
  useEffect(() => {
    if (typeof Image === 'undefined') {
      return;
    }
    for (const { file, id, status } of attachments) {
      if (
        status ||
        checked.current.has(id) ||
        !file.type.startsWith('image/')
      ) {
        continue;
      }
      checked.current.add(id);
      const url = URL.createObjectURL(file);
      const picture = new Image();
      picture.onload = () => URL.revokeObjectURL(url);
      picture.onerror = () => {
        URL.revokeObjectURL(url);
        composer.updateAttachment(id, { status: 'failed' });
      };
      picture.src = url;
    }
  }, [attachments, composer]);
};

/**
 * Where the person writes, as tall as its lines up to a limit, with the files they picked, the way
 * to ask they chose, and the main button: send, stop while the agent answers, or voice mode while
 * there is nothing to send. Enter sends, Shift+Enter starts a new line, and Enter while an input
 * method is still composing a character does neither. On a phone, Enter starts a new line and only
 * the button sends.
 *
 * Its parts are laid out by the composer around it, on one line or, once there is more to show,
 * with the files above the text and the buttons below.
 */
export const MessageComposerInputView = ({
  composer,
  disabled,
  isAnswering: answering,
  leading,
  onSend,
  isVoiceDisabled,
  onStartVoice,
  onStop,
  placeholder,
  trailing,
}: ComposerInputParams) => {
  const { t } = useAgentTranslation();
  const { attachments, selectedChatOption, text } =
    useMessageComposerState(composer);
  const input = useRef<HTMLTextAreaElement>(null);
  const growing = useRef<Animation>(undefined);
  const coarsePointer = useCoarsePointer();
  // Pictures that couldn't be read hold the question until they are removed.
  useUnreadablePictures(composer, attachments);
  const canSend =
    !disabled &&
    (text.trim() !== '' || attachments.length > 0) &&
    !attachments.some(({ status }) => status === 'failed');
  // `composer.focus()`, such as once a starter fills it: once the text shows, the caret goes after it.
  const [focusRequest, setFocusRequest] = useState(0);
  useEffect(
    () => composer.onFocus(() => setFocusRequest((n) => n + 1)),
    [composer],
  );
  useIsomorphicLayoutEffect(() => {
    const element = input.current;
    if (!focusRequest || !element) {
      return;
    }
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  }, [focusRequest]);

  // Sized to its lines each time the text changes, and each time its width does, which wraps
  // them differently.
  useIsomorphicLayoutEffect(() => {
    if (input.current) {
      fitToLines(input.current, growing);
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
        fitToLines(element, growing);
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Escape in an empty composer lets go of it.
    if (
      event.key === 'Escape' &&
      text === '' &&
      !event.nativeEvent.isComposing
    ) {
      event.currentTarget.blur();
      return;
    }
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      coarsePointer ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    if (canSend) {
      onSend();
    }
  };

  return (
    <>
      {leading}
      <div className="str-agents__message-composer__input">
        <SelectedAttachmentsRow
          attachments={attachments}
          onRemove={(id) => composer.removeAttachment(id)}
        />
        {selectedChatOption && (
          <div className="str-agents__message-composer__chips">
            <SelectedChatOptionChip
              disabled={disabled}
              onRemove={() => composer.selectChatOption(undefined)}
              option={selectedChatOption}
            />
          </div>
        )}
        <textarea
          aria-label={t('composer.input.accessibilityLabel', 'Message')}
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
            isVoiceDisabled={isVoiceDisabled}
            onStartVoice={onStartVoice}
            onStop={onStop}
          />
        </div>
      </div>
    </>
  );
};
