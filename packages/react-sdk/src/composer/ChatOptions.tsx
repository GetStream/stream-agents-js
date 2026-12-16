import {
  type ChatOption,
  type ChatOptionsListProps,
  chatOptionWords,
  thinkHarderChatOptionWith,
  toggledChatOption,
  useIsomorphicLayoutEffect,
  useMessageComposerState,
} from '@stream-io/stream-agents/react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  IconAIReasoning,
  IconCamera,
  IconImage,
  IconXmarkSmall,
} from '../icons.js';
import { cx, useReducedMotion } from '../internal/utils.js';
import { type StreamTFunction, useAgentTranslation } from '../i18n/index.js';
import type { MessageComposerState } from './MessageComposerState.js';

/**
 * "Think harder": a way to ask with a higher `reasoningEffort`, `high` unless told otherwise. Its
 * words come from `t`, the one `useAgentTranslation()` gives:
 *
 * ```tsx
 * const { t } = useAgentTranslation();
 * const chatOptions = useMemo(() => [thinkHarderChatOption(t)], [t]);
 * ```
 */
export const thinkHarderChatOption: (
  t: StreamTFunction,
  reasoningEffort?: string,
) => ChatOption = thinkHarderChatOptionWith(<IconAIReasoning />);

/** The ways to ask, one menu item each: the counterpart of iOS's `ChatOptionsList`. */
export const ChatOptionsList = ({
  onSelect,
  options,
  selectedId,
}: ChatOptionsListProps) => {
  const { t } = useAgentTranslation();
  return (
    <>
      {options.map((option) => {
        const { description, title } = chatOptionWords(option, t);
        return (
          <button
            aria-checked={option.id === selectedId}
            className="str-agents__chat-options__item"
            key={option.id}
            onClick={() => onSelect(option)}
            role="menuitemradio"
            type="button"
          >
            {option.icon && (
              <span className="str-agents__chat-options__item-icon">
                {option.icon}
              </span>
            )}
            <span className="str-agents__chat-options__item-text">
              <span className="str-agents__chat-options__item-title">
                {title}
              </span>
              {description && (
                <span className="str-agents__chat-options__item-description">
                  {description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </>
  );
};

/** What the `ComposerPickerView` slot renders: the menu the leading button opens. */
export type ComposerPickerParams = {
  readonly composer: MessageComposerState;
  /** Whether the menu offers to add photos. */
  readonly enableAttachments: boolean;
  /** Opens the browser's file picker for photos. */
  readonly onPickPhotos: () => void;
  /** Opens the camera to take a photo, where the browser can: undefined where it can't. */
  readonly onTakePhoto?: (() => void) | undefined;
};

/** How long the menu takes to shrink away as it closes. */
const CLOSE_MS = 160;

type AttachItemProps = {
  readonly icon: ReactNode;
  readonly title: string;
  readonly onSelect: () => void;
};

const AttachItem = ({ icon, onSelect, title }: AttachItemProps) => (
  <button
    className="str-agents__chat-options__item"
    onClick={onSelect}
    role="menuitem"
    type="button"
  >
    <span className="str-agents__chat-options__item-icon">{icon}</span>
    <span className="str-agents__chat-options__item-text">
      <span className="str-agents__chat-options__item-title">{title}</span>
    </span>
  </button>
);

/**
 * The menu of the composer's leading button: the camera where the browser can take a photo, the
 * photos, then the ways to ask as the agent's actions. Picking a way to ask again takes it back.
 * Up and Down (Home and End) move between its items; Escape or a click outside closes it. It grows
 * from the button as it opens and shrinks back into it as it closes.
 */
export const MessageComposerPickerView = ({
  composer,
  enableAttachments,
  onPickPhotos,
  onTakePhoto,
}: ComposerPickerParams) => {
  const { t } = useAgentTranslation();
  const { chatOptions, pickerShown, selectedChatOption } =
    useMessageComposerState(composer);
  const menu = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  // The menu stays a moment after it closes, out of reach, to shrink away. Worked out as it
  // renders, so the menu never leaves the page between open and shrinking.
  const [closing, setClosing] = useState(false);
  const [wasShown, setWasShown] = useState(pickerShown);
  if (wasShown !== pickerShown) {
    setWasShown(pickerShown);
    setClosing(!pickerShown && !reducedMotion);
  }
  useEffect(() => {
    if (!closing) {
      return undefined;
    }
    const timer = setTimeout(() => setClosing(false), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  // Out of reach while it shrinks. Set on the element, not as a prop: React 18 has no `inert`.
  useIsomorphicLayoutEffect(() => {
    menu.current?.toggleAttribute('inert', !pickerShown);
  });
  useEffect(() => {
    const element = menu.current;
    if (!pickerShown || !element) {
      return;
    }
    // What opened the menu, such as the leading button, which focus goes back to as it closes.
    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : undefined;
    element.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        composer.setPickerShown(false);
      }
    };
    // The leading button toggles the menu itself, so a click on it is not one outside.
    const onPointer = (event: PointerEvent) => {
      const anchor = element.closest('.str-agents__chat-options');
      if (event.target instanceof Node && !anchor?.contains(event.target)) {
        composer.setPickerShown(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
      // Focus left in the menu, or lost with it, would leave a keyboard user at the page's start.
      const focused = document.activeElement;
      if (
        opener?.isConnected &&
        (!focused || focused === document.body || element.contains(focused))
      ) {
        opener.focus();
      }
    };
  }, [composer, pickerShown]);
  if (!pickerShown && !closing) {
    return null;
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"], [role="menuitemradio"]',
      ),
    ];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = (
      {
        ArrowDown: (at + 1) % items.length,
        // From no item, up goes to the last.
        ArrowUp:
          at < 0 ? items.length - 1 : (at - 1 + items.length) % items.length,
        Home: 0,
        End: items.length - 1,
      } as Record<string, number>
    )[event.key];
    if (to !== undefined && items.length) {
      event.preventDefault();
      items[to]?.focus();
    }
  };
  return (
    <div
      aria-hidden={pickerShown ? undefined : true}
      aria-label={
        pickerShown
          ? t('composer.chatOptions.accessibilityLabel', 'Chat options')
          : undefined
      }
      className="str-agents__chat-options__list"
      data-closing={pickerShown ? undefined : ''}
      onKeyDown={onKeyDown}
      ref={menu}
      role={pickerShown ? 'menu' : undefined}
    >
      {onTakePhoto && (
        <AttachItem
          icon={<IconCamera />}
          onSelect={() => {
            composer.setPickerShown(false);
            onTakePhoto();
          }}
          title={t('composer.camera.label', 'Camera')}
        />
      )}
      {enableAttachments && (
        <AttachItem
          icon={<IconImage />}
          onSelect={() => {
            composer.setPickerShown(false);
            onPickPhotos();
          }}
          title={t('composer.photos.label', 'Photos')}
        />
      )}
      {chatOptions.length > 0 && (
        <>
          {(enableAttachments || onTakePhoto) && (
            <div
              className="str-agents__chat-options__divider"
              role="separator"
            />
          )}
          <div
            aria-label={t(
              'composer.agentActions.accessibilityLabel',
              'Agent actions',
            )}
            className="str-agents__chat-options__group"
            role="group"
          >
            <ChatOptionsList
              onSelect={(option) =>
                composer.selectChatOption(
                  toggledChatOption(selectedChatOption, option),
                )
              }
              options={chatOptions}
              selectedId={selectedChatOption?.id}
            />
          </div>
        </>
      )}
    </div>
  );
};

export type SelectedChatOptionChipProps = {
  readonly option: ChatOption;
  readonly onRemove: () => void;
  /** Whether its remove button can't be pressed, such as while the composer is disabled. */
  readonly disabled?: boolean | undefined;
  readonly className?: string | undefined;
};

/** The way to ask the person picked, with a button that takes it back. */
export const SelectedChatOptionChip = ({
  className,
  disabled = false,
  onRemove,
  option,
}: SelectedChatOptionChipProps) => {
  const { t } = useAgentTranslation();
  const shown = chatOptionWords(option, t);
  const title = shown.shortTitle ?? shown.title;
  return (
    <span className={cx('str-agents__chat-options__chip', className)}>
      {option.icon && (
        <span className="str-agents__chat-options__chip-icon">
          {option.icon}
        </span>
      )}
      <span className="str-agents__chat-options__chip-title">{title}</span>
      <button
        aria-label={t(
          'composer.chatOptions.remove.accessibilityLabel',
          'Remove {{ title }}',
          { title },
        )}
        className="str-agents__chat-options__chip-remove"
        disabled={disabled}
        onClick={onRemove}
        type="button"
      >
        <IconXmarkSmall />
      </button>
    </span>
  );
};
