import type { AgentSessionState } from '@stream-io/stream-agents/chat';
import {
  AIThinkingClock,
  isAnswering,
  type MessageListActions,
  type MessageListOffers,
  messageListShown,
  type MessageListTurnRows,
  NO_MESSAGE_LIST_ACTIONS,
  useAIUIHostRefresh,
  useIsomorphicLayoutEffect,
  useLoadOlderScheduler,
  useMessageListRows,
  useStateStore,
} from '@stream-io/stream-agents/react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { AIUIHost } from '../../generative-ui/AIUIHost.js';
import { cx } from '../../internal/utils.js';
import type { AgentSessionComponentFactory } from '../component-factory/types.js';
import {
  ComponentFactoryProvider,
  useComponentOverrides,
} from '../component-factory/context.js';
import {
  DefaultSessionEmptyState,
  DefaultSessionFooter,
} from '../SessionStates.js';
import { VoiceCallStatusView } from '../VoiceCallStatusView.js';
import { OlderMessagesLoadingView } from './OlderMessagesLoadingView.js';
import { END_SLACK, scrollScroller, topIn } from './scroll.js';
import { ScrollToLatestButton } from './ScrollToLatestButton.js';
import { TurnView } from './TurnView.js';
import { voiceCallsByTurn, voiceCallsOf } from './voiceCalls.js';

export type MessageListProps = {
  readonly state: AgentSessionState;
  /**
   * Shows the UI the agent writes for its replies in place of their text, with the renderers of
   * the formats it writes. Keep one host per conversation, for as long as it shows.
   */
  readonly ui?: AIUIHost | undefined;
  /** What the person can do with the messages: none by default. */
  readonly actions?: MessageListActions | undefined;
  /** Whether passive tool call rows show. Approvals and sign-ins show either way. True by default. */
  readonly showToolCalls?: boolean | undefined;
  /** The slots to change, over those of the `AgentSessionView` around it. */
  readonly componentFactory?: Partial<AgentSessionComponentFactory> | undefined;
  /**
   * Room left under the latest turn, in pixels, for a composer floating over the bottom of the
   * list. A new question pins to the top of what is visible above it.
   */
  readonly bottomInset?: number | undefined;
  /**
   * Shown under `EmptyView` while the conversation is empty, such as the starters, as a
   * `SuggestionCardDeck`. `AgentSessionView` puts its starters here.
   */
  readonly suggestionsView?: ReactNode | undefined;
  /**
   * The agent's turn to open the conversation at, rather than at its end: such as the one a voice
   * call's `waitingInChat` names, as `VoiceView`'s `onOpenChat` gives it. The list goes there once
   * for each turn, when its reply shows.
   */
  readonly revealTurnId?: string | undefined;
  readonly className?: string | undefined;
};

/**
 * The conversation, laid out by turn: each of the person's questions starts a turn, with the
 * agent's reply under it.
 *
 * - A new question pins to the top of what is visible, and the reply writes out below it without
 *   moving what is on screen. The latest turn is at least as tall as the list.
 * - It opens at its end; older messages load as the person scrolls to its start, and what is on
 *   screen stays in place as they arrive.
 * - A button scrolls back to the latest message when the end is out of view.
 * - The person's question shows at once, and the agent thinks under it until its reply shows
 *   something. The `Footer` slot follows the latest turn.
 */
export const MessageList = (props: MessageListProps) =>
  props.componentFactory ? (
    <ComponentFactoryProvider componentFactory={props.componentFactory}>
      <MessageListContent {...props} />
    </ComponentFactoryProvider>
  ) : (
    <MessageListContent {...props} />
  );

const MessageListContent = ({
  actions = NO_MESSAGE_LIST_ACTIONS,
  bottomInset = 0,
  className,
  revealTurnId,
  showToolCalls = true,
  state,
  suggestionsView,
  ui,
}: MessageListProps) => {
  const {
    EmptyView = DefaultSessionEmptyState,
    Footer = DefaultSessionFooter,
    OlderMessagesLoadingView: LoadingOlder = OlderMessagesLoadingView,
    ScrollToLatestButton: ToLatest = ScrollToLatestButton,
    VoiceCallStatus = VoiceCallStatusView,
  } = useComponentOverrides();
  const {
    hasOlderMessages,
    isSwitchingBranch,
    messages: all,
    ratings,
    status,
  } = useStateStore(state.state, messageListShown);

  const [clock] = useState(() => new AIThinkingClock());

  // Every reply's UI reaches its renderer before any row asks for its view, oldest first, whether
  // or not the row is on screen. The rows show again when the host says what one shows changed.
  const uiVersion = useAIUIHostRefresh(ui);
  ui?.receive(all);
  const canShowUI = useMemo(() => (ui ? ui.canShow.bind(ui) : undefined), [ui]);
  const { turns } = useMessageListRows({
    canShowUI,
    clock,
    messages: all,
    status,
  });
  const latest = turns[turns.length - 1];
  const { calls } = useStateStore(state.voiceCalls, voiceCallsOf);
  const { byTurn, leading } = useMemo(
    () => voiceCallsByTurn(turns, calls),
    [calls, turns],
  );
  // The agent thinks under the latest turn until its reply shows something.
  const thinking = !!latest?.tail?.isThinking;
  // When that thinking began. `useMessageListRows` starts the clock in an effect, after this has
  // rendered, so it is read in the next one: read while rendering, the clock still has the start
  // of a reply that is being written again.
  const thinkingTurnId = thinking ? latest?.id : undefined;
  const [began, setBegan] = useState<{
    since: number | undefined;
    turnId: string;
  }>();
  useIsomorphicLayoutEffect(() => {
    setBegan(
      thinkingTurnId === undefined
        ? undefined
        : { since: clock.start(thinkingTurnId), turnId: thinkingTurnId },
    );
  }, [clock, thinkingTurnId]);
  const thinkingSince =
    began?.turnId === thinkingTurnId ? began?.since : undefined;
  const busy = isAnswering(status) || isSwitchingBranch;

  const offers = useMemo<MessageListOffers>(
    () => ({ actions, busy, ratings, state }),
    [actions, busy, ratings, state],
  );

  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const turnElements = useRef(new Map<string, HTMLDivElement>());
  const registerTurn = useCallback(
    (id: string, element: HTMLDivElement | null) => {
      if (element) {
        turnElements.current.set(id, element);
      } else {
        turnElements.current.delete(id);
      }
    },
    [],
  );
  const [height, setHeight] = useState(0);
  const [isEndInView, setIsEndInView] = useState(true);
  const lastTurnIdRef = useRef<string | undefined>(undefined);
  lastTurnIdRef.current = latest?.id;
  const bottomInsetRef = useRef(bottomInset);
  bottomInsetRef.current = bottomInset;

  // The end is where the latest turn's content ends, above a floating composer: not the room the
  // latest turn's minimum height leaves under a short reply.
  const checkEnd = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const turn =
      lastTurnIdRef.current === undefined
        ? undefined
        : turnElements.current.get(lastTurnIdRef.current);
    const last = turn?.lastElementChild as HTMLElement | null | undefined;
    const end = last
      ? last.offsetTop + last.offsetHeight
      : scroller.scrollHeight - bottomInsetRef.current;
    const visibleEnd =
      scroller.scrollTop + scroller.clientHeight - bottomInsetRef.current;
    setIsEndInView(end <= visibleEnd + END_SLACK);
  }, []);

  useIsomorphicLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    setHeight(scroller.clientHeight);
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => {
      setHeight(scroller.clientHeight);
      checkEnd();
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [checkEnd]);

  // Content that grows without this rendering, such as an answer typing out or an image loading,
  // moves the end too.
  const hasTurns = turns.length > 0;
  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() => checkEnd());
    observer.observe(content);
    return () => observer.disconnect();
  }, [checkEnd, hasTurns]);

  // Where the turns in view were, the top one first, so older messages arriving above leave them in place.
  const held = useRef<{ id: string; top: number }[]>([]);
  const noteHeld = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    const top = scroller.scrollTop;
    const bottom = top + scroller.clientHeight;
    held.current = [...turnElements.current]
      .map(([id, element]) => ({ element, id }))
      .filter(
        ({ element }) =>
          element.offsetTop + element.offsetHeight > top &&
          element.offsetTop < bottom,
      )
      .sort((a, b) => a.element.offsetTop - b.element.offsetTop)
      .map(({ element, id }) => ({ id, top: element.offsetTop - top }));
  }, []);

  // Noting where the turns are reads the layout of each, so scrolling does it once a frame.
  const scrollFrame = useRef<number | undefined>(undefined);
  const onScroll = () => {
    if (scrollFrame.current !== undefined) {
      return;
    }
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = undefined;
      noteHeld();
      checkEnd();
    });
  };
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current ?? 0), []);

  const scrollToLatest = useCallback(() => {
    const scroller = scrollerRef.current;
    if (scroller) {
      scrollScroller(scroller, scroller.scrollHeight, true);
    }
  }, []);

  const firstTurnId = turns[0]?.id;
  const lastTurnId = latest?.id;
  const loadsOlder = hasOlderMessages && turns.length > 0;
  const shown = useRef<{
    firstTurnId?: string | undefined;
    height: number;
    lastTurnId?: string | undefined;
    loadsOlder: boolean;
    mounted: boolean;
  }>({
    height: 0,
    loadsOlder,
    mounted: false,
  });

  // Runs when the turns around what is in view change, not on every render: a reply streaming in
  // grows only the latest turn, which the observers above follow.
  useIsomorphicLayoutEffect(() => {
    const previous = shown.current;
    shown.current = {
      firstTurnId,
      height,
      lastTurnId,
      loadsOlder,
      mounted: true,
    };
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }
    if (!previous.mounted || (previous.height === 0 && height > 0)) {
      // Opens at its end, and again once its height is known, which sets where the end is.
      scroller.scrollTop = scroller.scrollHeight;
    } else if (
      previous.firstTurnId !== undefined &&
      (previous.firstTurnId !== firstTurnId ||
        previous.loadsOlder !== loadsOlder) &&
      previous.lastTurnId === lastTurnId
    ) {
      // Older messages arrived above what is in view, or the spinner came or went: the turn at
      // the top goes back to where it was, rather than being pushed.
      const anchor = held.current.find(({ id }) =>
        turnElements.current.has(id),
      );
      const element = anchor && turnElements.current.get(anchor.id);
      if (anchor && element) {
        scroller.scrollTop = element.offsetTop - anchor.top;
      }
    } else if (lastTurnId !== previous.lastTurnId && lastTurnId !== undefined) {
      // A new question pins to the top. A conversation replaced as a whole opens at its end.
      const continues =
        previous.lastTurnId !== undefined &&
        turnElements.current.has(previous.lastTurnId);
      const element = turnElements.current.get(lastTurnId);
      if (continues && element) {
        scrollScroller(scroller, element.offsetTop, true);
      } else {
        scroller.scrollTop = scroller.scrollHeight;
      }
    }
    noteHeld();
    checkEnd();
  }, [checkEnd, firstTurnId, height, lastTurnId, loadsOlder, noteHeld]);

  // The turn the list went to, and whether it was laid out by then: the effect above goes to the
  // end once it is, so this goes there again.
  const revealed = useRef<{ laidOut: boolean; turnId: string } | undefined>(
    undefined,
  );
  useIsomorphicLayoutEffect(() => {
    if (revealTurnId === undefined) {
      revealed.current = undefined;
      return;
    }
    const before =
      revealed.current?.turnId === revealTurnId ? revealed.current : undefined;
    const laidOut = height > 0;
    if (before && (before.laidOut || !laidOut)) {
      return;
    }
    const scroller = scrollerRef.current;
    const message = all.find(({ turnIds }) => turnIds?.includes(revealTurnId));
    const element =
      message &&
      scroller?.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(message.id)}"]`,
      );
    if (!scroller || !element) {
      return;
    }
    revealed.current = { laidOut, turnId: revealTurnId };
    scrollScroller(scroller, topIn(scroller, element), laidOut && !before);
    noteHeld();
    checkEnd();
  }, [all, checkEnd, height, noteHeld, revealTurnId]);

  // Loads older messages once the spinner above the turns has been in view a moment, and again
  // while it stays in view, 3 s later after a load that failed.
  const spinnerRef = useRef<HTMLDivElement>(null);
  const spinnerInView = useRef(false);
  const loadOlder = useCallback(() => state.loadOlderMessages(), [state]);
  const olderLoads = useLoadOlderScheduler({
    canLoadNow: () => spinnerInView.current,
    load: loadsOlder ? loadOlder : undefined,
  });
  useEffect(() => {
    const spinner = spinnerRef.current;
    const scroller = scrollerRef.current;
    if (
      !loadsOlder ||
      !spinner ||
      !scroller ||
      typeof IntersectionObserver === 'undefined'
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      ([visible]) => {
        spinnerInView.current = !!visible?.isIntersecting;
        if (spinnerInView.current) {
          olderLoads.schedule();
        } else {
          olderLoads.cancel();
        }
      },
      { root: scroller },
    );
    observer.observe(spinner);
    return () => {
      spinnerInView.current = false;
      olderLoads.cancel();
      observer.disconnect();
    };
  }, [loadsOlder, olderLoads]);

  const renderTurn = (turn: MessageListTurnRows) => {
    const isLatest = turn.id === lastTurnId;
    return (
      <TurnView
        calls={byTurn.get(turn.id)}
        clock={clock}
        isLatest={isLatest}
        key={turn.id}
        minHeight={
          isLatest && height ? Math.max(0, height - bottomInset) : undefined
        }
        offers={offers}
        register={registerTurn}
        showToolCalls={showToolCalls}
        thinking={isLatest && thinking}
        thinkingSince={isLatest ? thinkingSince : undefined}
        turn={turn}
        ui={ui}
        uiVersion={uiVersion}
      />
    );
  };

  return (
    <div className={cx('str-agents__message-list', className)}>
      <div
        className="str-agents__message-list__scroller"
        onScroll={onScroll}
        ref={scrollerRef}
      >
        {turns.length === 0 ? (
          // The footer can say why a first message isn't there, such as an error to retry.
          <div
            className="str-agents__message-list__empty"
            ref={contentRef}
            style={{ paddingBottom: bottomInset }}
          >
            <EmptyView />
            {suggestionsView !== undefined && suggestionsView !== null && (
              <div className="str-agents__message-list__suggestions">
                {suggestionsView}
              </div>
            )}
            <Footer showToolCalls={showToolCalls} state={state} />
            {calls.length > 0 && (
              <div className="str-agents__message-list__empty-calls">
                {calls.map((call) => (
                  <VoiceCallStatus call={call} key={call.id} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            className="str-agents__message-list__turns"
            ref={contentRef}
            style={{ paddingBottom: bottomInset }}
          >
            {loadsOlder && (
              // Watched to load older messages, so it is there even around a view showing nothing.
              <div className="str-agents__message-list__older" ref={spinnerRef}>
                <LoadingOlder />
              </div>
            )}
            {leading.map((call) => (
              <VoiceCallStatus call={call} key={call.id} />
            ))}
            {turns.map(renderTurn)}
          </div>
        )}
      </div>
      <div
        aria-hidden
        className="str-agents__message-list__edge"
        // Turns going on under the composer: its top edge fades them out.
        data-shown={!isEndInView && turns.length > 0 ? '' : undefined}
        style={{ bottom: bottomInset }}
      />
      {turns.length > 0 && (
        // It stays, out of reach, while the end is in view, so it can fade in and out.
        <div
          className="str-agents__message-list__to-latest"
          data-shown={isEndInView ? undefined : ''}
          style={{ bottom: bottomInset }}
        >
          <ToLatest scrollToLatest={scrollToLatest} />
        </div>
      )}
    </div>
  );
};
