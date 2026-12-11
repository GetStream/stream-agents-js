import { StateStore } from '@stream-io/state-store';

import type { Tool, ToolCallContext } from './tools.js';

/** How a question is answered: one choice, any number of them, or in the person's own words. */
export type UserQuestionKind = 'single_choice' | 'multiple_choice' | 'text';

/** What the agent asks the person, in the middle of its work. */
export type UserQuestion = {
  readonly question: string;
  readonly kind: UserQuestionKind;
  /** The choices, for `single_choice` and `multiple_choice`. */
  readonly options: readonly string[];
  /** Whether the person may skip it, and let the agent go on without an answer. */
  readonly allowSkip: boolean;
};

/** How the person answered: the choices they picked, or what they wrote, or that they skipped. */
export type UserAnswer =
  | { readonly skipped: true }
  | {
      readonly skipped: false;
      readonly choices: readonly string[];
      readonly text: string | undefined;
    };

/** A question asked in a tool call, and its answer once given. */
export type AskedQuestion = {
  /** The tool call that asks it: `AIToolCall.id`. */
  readonly callId: string;
  readonly toolName: string;
  readonly question: UserQuestion;
  /** Undefined until the person answers, or after the call stopped waiting for them. */
  readonly answer: UserAnswer | undefined;
  /** Whether the call stopped waiting before an answer came, as when the turn was stopped. */
  readonly expired: boolean;
};

export type UserQuestionsValue = {
  /** Every question asked, by the tool call that asked it. */
  readonly asked: Readonly<Record<string, AskedQuestion>>;
};

/**
 * The latest question still waiting for an answer, neither answered nor expired: of the tool
 * `toolName` when given, else of any.
 */
export const openQuestion = (
  asked: UserQuestionsValue['asked'],
  toolName?: string,
): AskedQuestion | undefined =>
  Object.values(asked)
    .reverse()
    .find(
      (question) =>
        !question.answer &&
        !question.expired &&
        (toolName === undefined || question.toolName === toolName),
    );

/** What the model is told the person said. */
const answerForModel = (answer: UserAnswer) => {
  if (answer.skipped) {
    return 'The person skipped the question. Go on without an answer, or ask in your reply.';
  }
  const said = [...answer.choices, ...(answer.text ? [answer.text] : [])];
  return `The person answered: ${said.join('; ')}`;
};

const kindOf = (kind: unknown): UserQuestionKind =>
  kind === 'single_choice' || kind === 'multiple_choice' ? kind : 'text';

/** A tool call's question as the model wrote it, made safe to show. */
const questionOf = (input: Readonly<Record<string, unknown>>): UserQuestion => {
  const options = Array.isArray(input['options'])
    ? input['options'].filter(
        (option): option is string => typeof option === 'string',
      )
    : [];
  const kind = kindOf(input['kind']);
  return {
    question: typeof input['question'] === 'string' ? input['question'] : '',
    // Choices with nothing to choose from are a question to answer in words.
    kind: kind !== 'text' && options.length === 0 ? 'text' : kind,
    options,
    allowSkip: input['allow_skip'] !== false,
  };
};

/**
 * The questions an agent asks the person in the middle of its work, through a tool of this
 * device's (`tool()`): one choice, several, or in their own words. A call waits until the person
 * answers or skips on the question's card, and the agent is told what they said.
 *
 * ```ts
 * const questions = new UserQuestions();
 * const tools = new Tools().register(questions.tool());
 * // In the views: a card for each `ask_user` call, reading `questions.state`.
 * ```
 */
export class UserQuestions {
  readonly state = new StateStore<UserQuestionsValue>({ asked: {} });
  private readonly waiting = new Map<string, (answer: UserAnswer) => void>();

  /**
   * The tool the agent asks with, `ask_user` unless named otherwise. A call waits for an answer
   * for up to `timeoutMs`, ten minutes unless told otherwise.
   */
  tool({
    name = 'ask_user',
    timeoutMs = 10 * 60 * 1000,
  }: { readonly name?: string; readonly timeoutMs?: number } = {}): Tool {
    return {
      name,
      description:
        'Asks the person a question when you need their choice or a detail to go on, and waits ' +
        'for their answer. Offer options when there are a few likely answers. Ask one thing at a ' +
        'time, and only what you cannot find out yourself.',
      parameters: {
        type: 'object',
        properties: {
          question: {
            type: 'string',
            description:
              'the question, short and in the words the person would use',
          },
          kind: {
            type: 'string',
            enum: ['single_choice', 'multiple_choice', 'text'],
            description:
              'one choice, any number of choices, or an answer in their own words',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description: 'the choices, for single_choice and multiple_choice',
          },
          allow_skip: {
            type: 'boolean',
            description:
              'whether they may skip it; true unless the work cannot go on without it',
          },
        },
        required: ['question', 'kind'],
      },
      displayTitle: 'Asking you a question',
      executor: 'client',
      timeoutMs,
      run: (input, context) => this.ask(name, questionOf(input), context),
    };
  }

  /** Answers the question of the call `callId`, which then tells the agent. */
  answer(callId: string, answer: UserAnswer): void {
    const resolve = this.waiting.get(callId);
    if (!resolve) {
      return;
    }
    this.waiting.delete(callId);
    this.update(callId, { answer });
    resolve(answer);
  }

  /** Skips the question of the call `callId`, which then tells the agent. */
  skip(callId: string): void {
    this.answer(callId, { skipped: true });
  }

  private async ask(
    toolName: string,
    question: UserQuestion,
    context: ToolCallContext,
  ): Promise<string> {
    const callId = context.id;
    this.state.partialNext({
      asked: {
        ...this.state.getLatestValue().asked,
        [callId]: {
          callId,
          toolName,
          question,
          answer: undefined,
          expired: false,
        },
      },
    });
    const answer = await new Promise<UserAnswer>((resolve, reject) => {
      this.waiting.set(callId, resolve);
      const stop = () => {
        if (this.waiting.delete(callId)) {
          this.update(callId, { expired: true });
        }
        reject(
          context.signal.reason ?? new Error('The question was not answered'),
        );
      };
      if (context.signal.aborted) {
        stop();
      } else {
        context.signal.addEventListener('abort', stop, { once: true });
      }
    });
    return answerForModel(answer);
  }

  private update(callId: string, change: Partial<AskedQuestion>) {
    const { asked } = this.state.getLatestValue();
    const was = asked[callId];
    if (was) {
      this.state.partialNext({
        asked: { ...asked, [callId]: { ...was, ...change } },
      });
    }
  }
}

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
