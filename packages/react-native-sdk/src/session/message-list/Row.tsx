import type { VoiceCallRecord } from '@stream-io/stream-agents/chat';
import {
  AIThinkingTurnContext,
  AIUIErrorBoundary,
  type MessageListRow,
} from '@stream-io/stream-agents/react';
import type { LegendListRenderItemProps } from '@legendapp/list/react-native';
import {
  memo,
  type PropsWithChildren,
  useContext,
  useMemo,
  useState,
} from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { primitives } from '../../internal/tokens';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView';
import { useAgentTheme } from '../../theme/context';
import { useComponentOverrides } from '../component-factory/context';
import { EndContentContext } from '../chat-list/endContent';
import {
  RiseFromComposerContext,
  RisingRow,
  useRisesFromComposer,
} from '../chat-list/riseFromComposer';
import { DefaultSessionFooter } from '../SessionStates';
import { VoiceCallStatusView } from '../VoiceCallStatusView';
import { ListContext } from './context';
import { EntryView } from './EntryView';
import {
  type ListRow,
  ROW_GAPS,
  THINKING_AFTER_RISE,
  THINKING_IN,
} from './rows';

const reportRowError = (error: unknown) => {
  if (__DEV__)
    console.error('A message failed to show, so it is left out', error);
};

const Tail = ({ children }: PropsWithChildren) => {
  const setEndContent = useContext(EndContentContext);
  return (
    <View
      onLayout={({ nativeEvent }) => setEndContent?.(nativeEvent.layout.height)}
      style={styles.tail}
    >
      {children}
    </View>
  );
};

export const Row = memo(({ row }: { row: MessageListRow }) => {
  const context = useContext(ListContext);
  const { Footer = DefaultSessionFooter, ThinkingView = AIThinkingView } =
    useComponentOverrides();
  const { conversation } = useAgentTheme();
  const clock = context?.clock;
  const turn = useMemo(
    () =>
      clock
        ? { clock, firstStepId: row.firstStepId, key: row.turnKey }
        : undefined,
    [clock, row.firstStepId, row.turnKey],
  );
  // Only the latest turn's rows keep a floor, read here so a row reused for another starts from
  // that row's floor. A plain view and state rather than an animated style: every row of a list
  // that scrolls fast mounts and is reused all the time, and an animated style costs each of them
  // a worklet sent to the UI thread. The floor only rises, long before a row shrinks, so it can
  // follow a frame after the row grows.
  const turnFloor = context?.turnFloor;
  const isHeld =
    !!turnFloor &&
    row.turnKey === turnFloor.turnKey &&
    !(row.kind === 'entry' && row.entry.isFromUser);
  const floor = isHeld ? (turnFloor?.heights.get(row.key) ?? 0) : 0;
  const [, setFloorRaised] = useState(0);
  const rise = useContext(RiseFromComposerContext);
  const thinkingIn =
    rise && !rise.reduceMotion ? THINKING_AFTER_RISE : THINKING_IN;
  const rises = useRisesFromComposer(
    row.key,
    row.kind === 'entry' && row.entry.isFromUser && !!row.entry.pending,
  );
  const onLayout = isHeld
    ? ({ nativeEvent }: LayoutChangeEvent) => {
        const height = nativeEvent.layout.height;
        if (height <= (turnFloor?.heights.get(row.key) ?? 0)) return;
        turnFloor?.heights.set(row.key, height);
        setFloorRaised((count) => count + 1);
      }
    : undefined;
  // The same element while only the floor changes, so raising it renders nothing inside.
  const content = useMemo(
    () =>
      context ? (
        <AIThinkingTurnContext.Provider value={turn}>
          {/* A row that throws while it renders, such as an app's message view given what it
              didn't expect, leaves only itself out rather than unmounting the conversation. It
              tries again when its row changes. */}
          <AIUIErrorBoundary onError={reportRowError} resetKey={row}>
            {row.kind === 'entry' ? (
              <EntryView
                entry={row.entry}
                offers={context.offers}
                showToolCalls={context.showToolCalls}
                thinkingSince={row.thinkingSince}
                ui={context.ui}
              />
            ) : (
              <Tail>
                <View />
                {row.isThinking ? (
                  <Animated.View entering={thinkingIn} style={styles.thinking}>
                    <ThinkingView
                      since={clock?.start(row.turnKey)}
                      state={context.offers.state}
                    />
                  </Animated.View>
                ) : null}
                <Footer
                  showToolCalls={context.showToolCalls}
                  state={context.offers.state}
                />
              </Tail>
            )}
          </AIUIErrorBoundary>
        </AIThinkingTurnContext.Provider>
      ) : null,
    [Footer, ThinkingView, clock, context, row, thinkingIn, turn],
  );
  if (!context) return null;
  const style = [
    styles.row,
    row.kind === 'entry' ? { paddingTop: ROW_GAPS[row.position] } : null,
    floor > 0 ? { minHeight: floor } : null,
    conversation?.row,
  ];
  return row.kind === 'entry' && row.entry.isFromUser ? (
    <RisingRow rises={rises} riseKey={row.key} style={style}>
      {content}
    </RisingRow>
  ) : (
    <View {...(onLayout ? { onLayout } : {})} style={style}>
      {content}
    </View>
  );
});
Row.displayName = 'MessageListRow';

const CallRow = memo(({ call }: { call: VoiceCallRecord }) => {
  const { VoiceCallStatus = VoiceCallStatusView } = useComponentOverrides();
  const { conversation } = useAgentTheme();
  return (
    <View style={[styles.row, styles.call, conversation?.row]}>
      <View style={styles.callStatus}>
        <VoiceCallStatus call={call} />
      </View>
    </View>
  );
});
CallRow.displayName = 'VoiceCallRow';

export const renderRow = ({ item }: LegendListRenderItemProps<ListRow>) =>
  item.kind === 'voice-call' ? (
    <CallRow call={item.call} />
  ) : (
    <Row row={item} />
  );

const styles = StyleSheet.create({
  call: { paddingTop: ROW_GAPS.message },
  // What follows brings the gap between messages, and a call's line has a smaller one.
  callStatus: {
    marginBottom: primitives.spacingMd - ROW_GAPS.message,
  },
  row: { paddingHorizontal: primitives.spacingMd },
  tail: { gap: primitives.spacingMd },
  thinking: { marginTop: primitives.spacingXs },
});
