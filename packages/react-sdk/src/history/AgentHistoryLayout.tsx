import {
  useIsomorphicLayoutEffect,
  useStableCallback,
} from '@stream-io/stream-agents/react';
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

import { IconSidebar } from '../icons.js';
import { cx } from '../internal/utils.js';
import { useAgentTranslation } from '../i18n/index.js';

export type AgentHistoryLayoutProps = {
  /** The history, such as an `AgentHistoryView`. */
  readonly sidebar: ReactNode;
  /** The conversation, with an `AgentHistoryToggle` where the sidebar is opened from. */
  readonly children: ReactNode;
  /** Whether a wide layout starts with its sidebar open, as it does by default. */
  readonly defaultOpen?: boolean | undefined;
  /**
   * Called as a person or `toggle` opens or closes the sidebar, not as a change of width does:
   * with whether it is over the conversation, as in a narrow layout, rather than beside it.
   * As an overlay closes, the conversation can't take focus yet here, nor in the sidebar's
   * `onOpen` and `onNewChat`: focus it from a `useEffect` instead, not a layout effect.
   */
  readonly onOpenChange?:
    ((open: boolean, how: { readonly isOverlay: boolean }) => void) | undefined;
  readonly className?: string | undefined;
};

export type AgentHistoryLayoutValue = {
  readonly isOpen: boolean;
  /** Whether the sidebar is over the conversation when open, as in a narrow layout. */
  readonly isOverlay: boolean;
  /** Opens the sidebar, or closes it. Always the same function. */
  readonly toggle: () => void;
};

/** The width from which the sidebar is beside the conversation. */
const WIDE = 1024;

const TOGGLE = '.str-agents__history__toggle';
const CLOSE = '.str-agents__history__close';

type LayoutState = {
  readonly isOverlay: boolean;
  /** Wide and narrow each have their own, so a window made wide again is as it was. */
  readonly isWideOpen: boolean;
  readonly isOverlayOpen: boolean;
  /** Whether what changed last slides: opening and closing do, another width doesn't. */
  readonly slides: boolean;
};

const isOpenIn = ({ isOverlay, isOverlayOpen, isWideOpen }: LayoutState) =>
  isOverlay ? isOverlayOpen : isWideOpen;

const LayoutContext = createContext<
  | {
      readonly layout: AgentHistoryLayoutValue;
      /** Closes the sidebar if it is over the conversation. */
      readonly closeOverlay: () => void;
    }
  | undefined
>(undefined);

/** For the sidebar's own parts: the layout around them, if there is one. */
export const useLayoutContext = () => useContext(LayoutContext);

/**
 * Whether the sidebar of the `AgentHistoryLayout` around is open, and what opens and closes it,
 * such as for a keyboard shortcut of the app's. Undefined outside a layout.
 */
export const useAgentHistoryLayout = (): AgentHistoryLayoutValue | undefined =>
  useLayoutContext()?.layout;

/**
 * An agent's history beside its conversation, which stays mounted as the sidebar opens and
 * closes. Less than 1024px wide, the sidebar is over the conversation and starts closed; the
 * scrim, Escape, and opening or starting a conversation close it.
 *
 * It has no keyboard shortcut and remembers nothing: `useAgentHistoryLayout`, `defaultOpen` and
 * `onOpenChange` are for an app that does.
 *
 * ```tsx
 * <AgentHistoryLayout
 *   sidebar={
 *     history && (
 *       <AgentHistoryView
 *         onNewChat={() => open(undefined)}
 *         onOpen={(item) => open(item.id)}
 *         selectedId={sessionId}
 *         state={history}
 *       />
 *     )
 *   }
 * >
 *   <header>
 *     <AgentHistoryToggle />
 *   </header>
 *   <AgentSessionView state={conversation} />
 * </AgentHistoryLayout>
 * ```
 */
export const AgentHistoryLayout = ({
  children,
  className,
  defaultOpen = true,
  onOpenChange,
  sidebar,
}: AgentHistoryLayoutProps) => {
  const { t } = useAgentTranslation();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // Wide until measured, as on a server.
  const [state, setState] = useState<LayoutState>({
    isOverlay: false,
    isOverlayOpen: false,
    isWideOpen: defaultOpen,
    slides: false,
  });
  const { isOverlay, slides } = state;
  const isOpen = isOpenIn(state);

  /** The state to come, for two changes before a render. */
  const latest = useRef(state);
  /** Whether focus goes to the other side once this has rendered. */
  const movesFocus = useRef(false);
  const change = (next: LayoutState) => {
    const opens = isOpenIn(next);
    const isChange = opens !== isOpenIn(latest.current);
    latest.current = next;
    setState(next);
    const focused = document.activeElement;
    if (!isChange || !(focused instanceof HTMLElement)) {
      return;
    }
    // Only from what goes away: a shortcut pressed while typing leaves the cursor where it is.
    if (opens) {
      movesFocus.current ||=
        focused.matches(TOGGLE) && !!content.current?.contains(focused);
    } else if (panel.current?.contains(focused)) {
      movesFocus.current = true;
      // Now, while it can still act on it: a rename saves as it loses focus.
      focused.blur();
    }
  };

  const setOpen = (open: boolean) => {
    const { current } = latest;
    if (current.isOverlay) {
      movesFocus.current = true;
      change({ ...current, isOverlayOpen: open, slides: true });
    } else {
      change({ ...current, isWideOpen: open, slides: true });
    }
    onOpenChange?.(open, { isOverlay: current.isOverlay });
  };
  const toggle = useStableCallback(() => setOpen(!isOpenIn(latest.current)));
  const closeOverlay = useStableCallback(() => {
    if (latest.current.isOverlay && latest.current.isOverlayOpen) {
      setOpen(false);
    }
  });

  const measure = useStableCallback(() => {
    const width = root.current?.offsetWidth;
    const { current } = latest;
    // Without a width it is not on screen, such as in a tab that is hidden.
    if (width && width < WIDE !== current.isOverlay) {
      change({
        ...current,
        isOverlay: !current.isOverlay,
        isOverlayOpen: false,
        slides: false,
      });
    }
  });
  // Before the first paint, so a narrow layout doesn't flash its sidebar.
  useIsomorphicLayoutEffect(() => {
    if (!root.current || typeof ResizeObserver === 'undefined') {
      return;
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [measure]);

  // Out of reach. Set on the elements, not as a prop: React 18 has no `inert`.
  useIsomorphicLayoutEffect(() => {
    panel.current?.toggleAttribute('inert', !isOpen);
    content.current?.toggleAttribute('inert', isOpen && isOverlay);
  }, [isOpen, isOverlay]);
  // After it: what is inert takes no focus.
  useIsomorphicLayoutEffect(() => {
    if (!movesFocus.current || state !== latest.current) {
      return;
    }
    movesFocus.current = false;
    const side = isOpen ? panel.current : content.current;
    // The app may have put it somewhere there itself, such as in its composer.
    if (!side || side.contains(document.activeElement)) {
      return;
    }
    const button = side.querySelector<HTMLElement>(isOpen ? CLOSE : TOGGLE);
    // It may still be on its way in: scrolling to it would move the page.
    (button ?? (isOpen ? side : undefined))?.focus({ preventScroll: true });
  });

  const onKeyDown = (event: KeyboardEvent) => {
    // What is open in the sidebar has taken its own Escape, and so has an input method, whose
    // last key Safari sends with this code.
    if (
      event.key === 'Escape' &&
      !event.defaultPrevented &&
      !event.nativeEvent.isComposing &&
      event.keyCode !== 229 &&
      isOpen &&
      isOverlay
    ) {
      event.preventDefault();
      closeOverlay();
    }
  };

  const value = useMemo(
    () => ({ closeOverlay, layout: { isOpen, isOverlay, toggle } }),
    [closeOverlay, isOpen, isOverlay, toggle],
  );
  return (
    <LayoutContext.Provider value={value}>
      <div
        className={cx('str-agents__history-layout', className)}
        data-open={isOpen ? '' : undefined}
        data-overlay={isOverlay ? '' : undefined}
        data-slides={slides ? '' : undefined}
        ref={root}
      >
        <div
          aria-hidden
          className="str-agents__history-layout__scrim"
          onClick={closeOverlay}
        />
        <aside
          aria-label={t('history.sidebar.label', 'Conversations')}
          className="str-agents__history-layout__sidebar"
          onKeyDown={onKeyDown}
          ref={panel}
          // A press between its buttons keeps focus, and so Escape, in it.
          tabIndex={-1}
        >
          {sidebar}
        </aside>
        <div className="str-agents__history-layout__content" ref={content}>
          {children}
        </div>
      </div>
    </LayoutContext.Provider>
  );
};

export type AgentHistoryToggleProps = {
  readonly className?: string | undefined;
};

/**
 * The button that opens the sidebar of the `AgentHistoryLayout` around, for the app's header.
 * It shows only while the sidebar is closed: open, the sidebar has a button of its own.
 */
export const AgentHistoryToggle = ({ className }: AgentHistoryToggleProps) => {
  const { t } = useAgentTranslation();
  const layout = useAgentHistoryLayout();
  if (!layout || layout.isOpen) {
    return null;
  }
  const label = t('history.open.label', 'Open sidebar');
  return (
    <button
      aria-label={label}
      className={cx(
        'str-agents__history__icon-button',
        'str-agents__history__toggle',
        className,
      )}
      onClick={layout.toggle}
      title={label}
      type="button"
    >
      <IconSidebar />
    </button>
  );
};
