import type {
  PlanItem,
  TaskPlans,
  TaskPlansValue,
} from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import type { ComponentType } from 'react';

import {
  IconCheckmark,
  IconCircleDashed,
  IconLoading,
  IconMinusCircle,
} from '../icons.js';
import { cx } from '../internal/utils.js';
import type { ToolViewParams } from '../session/AgentSessionComponentFactory.js';
import { type StreamTFunction, useAgentTranslation } from '../i18n/index.js';
import { AIToolCallView } from './AIToolCallView.js';
import { memoToolView } from './toolViews.js';

const StepIcon = ({ status }: Pick<PlanItem, 'status'>) => {
  switch (status) {
    case 'done':
      return <IconCheckmark />;
    case 'in_progress':
      return <IconLoading />;
    case 'skipped':
      return <IconMinusCircle />;
    default:
      return <IconCircleDashed />;
  }
};

// A step's status in words, for a screen reader. A status this package doesn't know reads as not
// started.
const stepStatusLabel = (status: PlanItem['status'], t: StreamTFunction) => {
  switch (status) {
    case 'done':
      return t('plan.step.done.label', 'Done');
    case 'in_progress':
      return t('plan.step.inProgress.label', 'In progress');
    case 'skipped':
      return t('plan.step.skipped.label', 'Skipped');
    default:
      return t('plan.step.notStarted.label', 'Not started');
  }
};

export type AgentTaskListProps = {
  readonly items: readonly PlanItem[];
  readonly className?: string | undefined;
};

/**
 * The plan the agent works through, as a checklist: each step waiting, under way, done or
 * skipped, and how many are done.
 */
export const AgentTaskList = ({ className, items }: AgentTaskListProps) => {
  const { t } = useAgentTranslation();
  const done = items.filter(({ status }) => status === 'done').length;
  return (
    <section
      aria-label={t('plan.header.title', 'Plan')}
      className={cx('str-agents__task-list', className)}
    >
      <div className="str-agents__task-list__header">
        <span className="str-agents__task-list__title">
          {t('plan.header.title', 'Plan')}
        </span>
        <span className="str-agents__task-list__progress">
          {t('plan.progress.label', '{{ done }} of {{ total }} done', {
            done,
            total: items.length,
          })}
        </span>
      </div>
      <ol className="str-agents__task-list__items">
        {items.map((item, index) => (
          <li
            className="str-agents__task-list__item"
            data-status={item.status}
            key={`${index}:${item.title}`}
          >
            <span className="str-agents__task-list__icon">
              <StepIcon status={item.status} />
            </span>
            <span className="str-agents__task-list__text">{item.title}</span>
            <span className="str-agents__visually-hidden">
              {stepStatusLabel(item.status, t)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
};

const plansSelector = ({ latest, plans }: TaskPlansValue) => ({
  latest,
  plans,
});

/**
 * The views of the `ToolViews` slot for the agent's plan: the turn's latest plan, written with
 * `plans.tool()` (named `toolName` if it was named otherwise), as an `AgentTaskList` where its
 * call is, and nothing for the turn's earlier versions of it. A call whose plan this page didn't
 * see, such as one from before it opened, shows as a plain tool call.
 */
export const taskPlanViews = (
  plans: TaskPlans,
  toolName = 'update_plan',
): Record<string, ComponentType<ToolViewParams>> =>
  memoToolView(
    plans,
    toolName,
    () =>
      function TaskPlanView({ call }: ToolViewParams) {
        const { latest, plans: written } = useStateStore(
          plans.state,
          plansSelector,
        );
        const plan = written[call.id];
        if (!plan) {
          return <AIToolCallView part={call} />;
        }
        if (latest[plan.turnId] !== plan.callId) {
          return null;
        }
        return <AgentTaskList items={plan.items} />;
      },
  );
