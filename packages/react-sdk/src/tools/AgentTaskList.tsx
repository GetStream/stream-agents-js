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
import { useAgentStrings } from '../strings.js';
import { AIToolCallView } from './AIToolCallView.js';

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

export type AgentTaskListProps = {
  readonly items: readonly PlanItem[];
  readonly className?: string | undefined;
};

/**
 * The plan the agent works through, as a checklist: each step waiting, under way, done or
 * skipped, and how many are done.
 */
export const AgentTaskList = ({ className, items }: AgentTaskListProps) => {
  const strings = useAgentStrings();
  const done = items.filter(({ status }) => status === 'done').length;
  return (
    <section
      aria-label={strings.plan}
      className={cx('str-agents__task-list', className)}
    >
      <div className="str-agents__task-list__header">
        <span className="str-agents__task-list__title">{strings.plan}</span>
        <span className="str-agents__task-list__progress">
          {strings.planProgress(done, items.length)}
        </span>
      </div>
      <ol className="str-agents__task-list__items">
        {items.map((item, index) => (
          <li
            className={cx(
              'str-agents__task-list__item',
              `str-agents__task-list__item--${item.status}`,
            )}
            data-status={item.status}
            key={`${index}:${item.title}`}
          >
            <span className="str-agents__task-list__icon">
              <StepIcon status={item.status} />
            </span>
            <span className="str-agents__task-list__text">{item.title}</span>
            <span className="str-agents__visually-hidden">
              {strings.planStepStatus(item.status)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
};

/** The views made for each store, by tool name: the same component each time they are asked for. */
const planViews = new WeakMap<
  TaskPlans,
  Map<string, ComponentType<ToolViewParams>>
>();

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
): Record<string, ComponentType<ToolViewParams>> => {
  // One component per store and name, so calling this in a render doesn't remount the list.
  const made = planViews.get(plans) ?? new Map();
  planViews.set(plans, made);
  let View = made.get(toolName);
  if (!View) {
    View = function TaskPlanView({ call }: ToolViewParams) {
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
    };
    made.set(toolName, View);
  }
  return { [toolName]: View };
};
