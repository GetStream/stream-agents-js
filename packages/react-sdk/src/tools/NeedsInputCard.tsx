import {
  type AskedQuestion,
  openQuestion,
  type UserAnswer,
  type UserQuestion,
  type UserQuestions,
  type UserQuestionsValue,
} from '@stream-io/stream-agents';
import { useStateStore } from '@stream-io/stream-agents/react';
import { type ComponentType, type FormEvent, useId, useState } from 'react';

import { IconAIHandRaised } from '../icons.js';
import { cx } from '../internal/utils.js';
import type { ToolViewParams } from '../session/AgentSessionComponentFactory.js';
import { useAgentTranslation } from '../i18n/index.js';
import { AIToolCallView } from './AIToolCallView.js';
import { memoToolView } from './toolViews.js';

export type NeedsInputCardProps = {
  readonly question: UserQuestion;
  /** The answer once given: the card then shows it, as a receipt. */
  readonly answer?: UserAnswer | undefined;
  /** Whether the agent stopped waiting for an answer, as when its turn was stopped. */
  readonly expired?: boolean | undefined;
  readonly onAnswer: (answer: UserAnswer) => void;
  readonly className?: string | undefined;
};

const answerText = (answer: UserAnswer) =>
  answer.skipped
    ? undefined
    : [...answer.choices, ...(answer.text ? [answer.text] : [])].join(', ');

/**
 * A question the agent asks the person in the middle of its work: one choice, any number of
 * them, or in their own words, with Skip where the agent can go on without it. Once answered it
 * stays as a receipt of the answer.
 */
export const NeedsInputCard = ({
  answer,
  className,
  expired = false,
  onAnswer,
  question,
}: NeedsInputCardProps) => {
  const { t } = useAgentTranslation();
  const titleId = useId();
  const [picked, setPicked] = useState<readonly string[]>([]);
  const [text, setText] = useState('');
  const open = !answer && !expired;
  const multiple = question.kind === 'multiple_choice';
  const choices = question.kind !== 'text';

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const written = text.trim();
    if (multiple ? picked.length === 0 : written === '') {
      return;
    }
    onAnswer({
      skipped: false,
      choices: multiple ? picked : [],
      text: multiple ? undefined : written,
    });
  };

  return (
    <section
      aria-labelledby={titleId}
      className={cx(
        'str-agents__needs-input',
        !open && 'str-agents__needs-input--closed',
        className,
      )}
    >
      <div className="str-agents__needs-input__header">
        <span className="str-agents__needs-input__icon">
          <IconAIHandRaised />
        </span>
        <span className="str-agents__needs-input__label">
          {t('question.needsInput.label', 'Needs your input')}
        </span>
      </div>
      <p className="str-agents__needs-input__question" id={titleId}>
        {question.question}
      </p>
      {answer ? (
        <p className="str-agents__needs-input__receipt">
          {answer.skipped
            ? t('question.skipped.text', 'You skipped this question.')
            : t('question.answered.text', 'You answered: {{ answer }}', {
                answer: answerText(answer) ?? '',
              })}
        </p>
      ) : expired ? (
        <p className="str-agents__needs-input__receipt">
          {t('question.expired.text', 'No longer waiting for an answer.')}
        </p>
      ) : (
        <form className="str-agents__needs-input__form" onSubmit={submit}>
          {choices && (
            <div
              aria-labelledby={titleId}
              className="str-agents__needs-input__options"
              role="group"
            >
              {question.options.map((option) =>
                multiple ? (
                  <button
                    aria-pressed={picked.includes(option)}
                    className="str-agents__needs-input__option"
                    key={option}
                    onClick={() =>
                      setPicked((was) =>
                        was.includes(option)
                          ? was.filter((one) => one !== option)
                          : [...was, option],
                      )
                    }
                    type="button"
                  >
                    {option}
                  </button>
                ) : (
                  <button
                    className="str-agents__needs-input__option"
                    key={option}
                    onClick={() =>
                      onAnswer({
                        skipped: false,
                        choices: [option],
                        text: undefined,
                      })
                    }
                    type="button"
                  >
                    {option}
                  </button>
                ),
              )}
            </div>
          )}
          {!choices && (
            <textarea
              aria-label={t('question.answer.label', 'Your answer')}
              className="str-agents__needs-input__text"
              onChange={(event) => setText(event.target.value)}
              placeholder={t('question.answer.label', 'Your answer')}
              rows={2}
              value={text}
            />
          )}
          <div className="str-agents__needs-input__actions">
            {question.allowSkip && (
              <button
                className="str-agents__button str-agents__button--secondary"
                onClick={() => onAnswer({ skipped: true })}
                type="button"
              >
                {t('question.skip.label', 'Skip')}
              </button>
            )}
            {(multiple || !choices) && (
              <button
                className="str-agents__button str-agents__button--primary"
                disabled={multiple ? picked.length === 0 : text.trim() === ''}
                type="submit"
              >
                {t('question.submit.label', 'Send')}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
};

const askedSelector = ({ asked }: UserQuestionsValue) => ({ asked });

/**
 * The question a call asks, by its id. While the call still runs, and only then, the latest
 * question still open for its tool stands in, should the conversation know the call by another id
 * than the device that ran it: a finished call, such as one from before the page opened, never
 * shows a question that isn't its own.
 */
const askedBy = (
  asked: UserQuestionsValue['asked'],
  call: ToolViewParams['call'],
): AskedQuestion | undefined => {
  const own = asked[call.id];
  if (own || call.status !== 'running') {
    return own;
  }
  return openQuestion(asked, call.name);
};

/**
 * The views of the `ToolViews` slot for the agent's questions: a `NeedsInputCard` for each call
 * to `questions.tool()`, named `toolName` if it was named otherwise. A call whose question this
 * page didn't ask, such as one from before it opened, shows as a plain tool call.
 *
 * ```tsx
 * <AgentSessionView componentFactory={{ ToolViews: { ...userQuestionViews(questions) } }} />
 * ```
 */
export const userQuestionViews = (
  questions: UserQuestions,
  toolName = 'ask_user',
): Record<string, ComponentType<ToolViewParams>> =>
  memoToolView(
    questions,
    toolName,
    () =>
      function UserQuestionView({ call }: ToolViewParams) {
        const { asked } = useStateStore(questions.state, askedSelector);
        const shown = askedBy(asked, call);
        if (!shown) {
          return <AIToolCallView part={call} />;
        }
        return (
          <NeedsInputCard
            answer={shown.answer}
            expired={shown.expired}
            onAnswer={(answer) => questions.answer(shown.callId, answer)}
            question={shown.question}
          />
        );
      },
  );
