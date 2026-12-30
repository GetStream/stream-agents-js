import {
  type AIThinkingClock,
  AIThinkingTurnContext,
  type MessageListOffers,
  type MessageListTurnRows,
} from '@stream-io/stream-agents/react';
import { Fragment, useCallback, useMemo } from 'react';

import type { AIUIHost } from '../../generative-ui/AIUIHost.js';
import { cx } from '../../internal/utils.js';
import { AIThinkingView } from '../../reasoning/StreamingReasoningView.js';
import { useComponentOverrides } from '../component-factory/context.js';
import { DefaultSessionFooter } from '../SessionStates.js';
import { VoiceCallStatusView } from '../VoiceCallStatusView.js';
import { EntryView } from './EntryView.js';
import type { TurnVoiceCall } from './voiceCalls.js';

type TurnViewProps = {
  readonly turn: MessageListTurnRows;
  /** The voice calls made in it. */
  readonly calls: readonly TurnVoiceCall[] | undefined;
  readonly isLatest: boolean;
  /** Whether the agent thinks under the turn, the latest. */
  readonly thinking: boolean;
  /** When it began thinking, or undefined as it begins. */
  readonly thinkingSince: number | undefined;
  readonly minHeight: number | undefined;
  readonly clock: AIThinkingClock;
  readonly offers: MessageListOffers;
  readonly ui: AIUIHost | undefined;
  readonly uiVersion: unknown;
  readonly showToolCalls: boolean;
  readonly register: (id: string, element: HTMLDivElement | null) => void;
};

export const TurnView = ({
  calls,
  clock,
  isLatest,
  minHeight,
  offers,
  register,
  showToolCalls,
  thinking,
  thinkingSince: turnThinkingSince,
  turn,
  ui,
  uiVersion,
}: TurnViewProps) => {
  const {
    Footer = DefaultSessionFooter,
    ThinkingView = AIThinkingView,
    VoiceCallStatus = VoiceCallStatusView,
  } = useComponentOverrides();
  const { id } = turn;
  const firstStepId = turn.rows[0]?.firstStepId;
  // The same while the turn's thinking is, so its views don't draw again for a reply's words.
  const thinkingTurn = useMemo(
    () => ({ clock, firstStepId, key: id }),
    [clock, firstStepId, id],
  );
  const ref = useCallback(
    (element: HTMLDivElement | null) => register(id, element),
    [id, register],
  );
  return (
    <div
      className={cx(
        'str-agents__message-list__turn',
        isLatest && 'str-agents__message-list__turn--latest',
      )}
      data-turn-id={id}
      ref={ref}
      style={minHeight === undefined ? undefined : { minHeight }}
    >
      <AIThinkingTurnContext.Provider value={thinkingTurn}>
        {turn.rows.map(({ entry, key, thinkingSince }, row) => (
          <Fragment key={key}>
            <EntryView
              entry={entry}
              offers={offers}
              showToolCalls={showToolCalls}
              thinkingSince={thinkingSince}
              ui={ui}
              uiVersion={uiVersion}
            />
            {calls?.map(
              ({ afterRow, call }) =>
                afterRow === row && (
                  <VoiceCallStatus call={call} key={call.id} />
                ),
            )}
          </Fragment>
        ))}
        {isLatest && thinking && (
          <ThinkingView since={turnThinkingSince} state={offers.state} />
        )}
        {turn.tail !== undefined && (
          <Footer showToolCalls={showToolCalls} state={offers.state} />
        )}
      </AIThinkingTurnContext.Provider>
    </div>
  );
};
