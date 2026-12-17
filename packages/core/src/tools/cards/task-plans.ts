import { StateStore } from '@stream-io/state-store';

import type { Tool } from '../types.js';

/** How far one step of a plan is. */
export type PlanItemStatus = 'pending' | 'in_progress' | 'done' | 'skipped';

/** One step of a plan the agent works through. */
export type PlanItem = {
  readonly title: string;
  readonly status: PlanItemStatus;
};

/** A plan as one call wrote it. */
export type TaskPlan = {
  readonly callId: string;
  readonly turnId: string;
  readonly items: readonly PlanItem[];
};

export type TaskPlansValue = {
  /** Every plan written, by the tool call that wrote it. */
  readonly plans: Readonly<Record<string, TaskPlan>>;
  /** The call that wrote each turn's latest plan, by turn: the one the views show. */
  readonly latest: Readonly<Record<string, string>>;
};

const statusOf = (status: unknown): PlanItemStatus =>
  status === 'in_progress' || status === 'done' || status === 'skipped'
    ? status
    : 'pending';

const itemsOf = (input: Readonly<Record<string, unknown>>): PlanItem[] =>
  (Array.isArray(input['items']) ? input['items'] : []).flatMap(
    (item: unknown) => {
      if (!item || typeof item !== 'object') return [];
      const { status, title } = item as Record<string, unknown>;
      return typeof title === 'string' && title
        ? [{ title, status: statusOf(status) }]
        : [];
    },
  );

/**
 * The plans an agent works through, step by step, written with a tool of this device's
 * (`tool()`): each call writes the plan whole, each step pending, in progress, done or skipped,
 * and the views show the latest of a turn's plans as a live checklist.
 *
 * ```ts
 * const plans = new TaskPlans();
 * const tools = new Tools().register(plans.tool());
 * ```
 */
export class TaskPlans {
  readonly state = new StateStore<TaskPlansValue>({ plans: {}, latest: {} });

  /** The tool the agent writes its plan with, `update_plan` unless named otherwise. */
  tool({ name = 'update_plan' }: { readonly name?: string } = {}): Tool {
    return {
      name,
      description:
        'Shows the person your plan for work of several steps, as a checklist, and keeps it ' +
        'current: call it with the whole plan when you start, and again as each step starts, ' +
        'ends or is skipped.',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: {
                  type: 'string',
                  description: 'the step, in a few words',
                },
                status: {
                  type: 'string',
                  enum: ['pending', 'in_progress', 'done', 'skipped'],
                },
              },
              required: ['title', 'status'],
            },
          },
        },
        required: ['items'],
      },
      displayTitle: 'Updating the plan',
      executor: 'client',
      run: (input, context) => {
        const plan = {
          callId: context.id,
          turnId: context.turnId,
          items: itemsOf(input),
        };
        const { latest, plans } = this.state.getLatestValue();
        this.state.next({
          plans: { ...plans, [plan.callId]: plan },
          latest: { ...latest, [plan.turnId]: plan.callId },
        });
        return 'The plan is shown to the person.';
      },
    };
  }
}
