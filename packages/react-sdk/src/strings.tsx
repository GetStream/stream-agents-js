import {
  coreAgentStrings,
  createMergedContext,
} from '@stream-io/stream-agents/react';
import type { ReactNode } from 'react';

/**
 * Every word the views show, in English: the counterpart of `L10n` in iOS's `StreamAgentsUI`.
 * A string that takes a value is a function of it. Pass the ones to change, in any language, to
 * `AgentStringsProvider`. Most are `coreAgentStrings`, which the React Native views show too.
 */
export const defaultAgentStrings = {
  ...coreAgentStrings,

  // The composer: the browser's speech recognition.
  speechRecognitionDenied:
    "Speech recognition isn't allowed. Check the browser's permissions.",
  recognizerUnavailable: "Speech recognition isn't available in this browser.",
  cancelDictation: 'Cancel dictation',
  transcribing: 'Transcribing…',
  dictationLevel: 'Microphone level',

  // The composer: its menu and its main button.
  camera: 'Camera',
  agentActions: 'Agent actions',
  startVoice: 'Start voice mode',

  // The starters of an empty conversation, a stack of cards.
  suggestionsCarousel: 'carousel',
  suggestionOf: (title: string, position: number, count: number) =>
    `${title}, ${position} of ${count}`,
  previousSuggestion: 'Previous suggestion',
  nextSuggestion: 'Next suggestion',

  // Messages.
  imageLink: (description: string) => `Image: ${description}`,
  openOriginal: 'Open original',
  editMessage: 'Edit message',
  save: 'Save',
  chartLoading: 'Loading chart…',
  footnotes: 'Footnotes',
  footnoteBack: (label: string) => `Back to reference ${label}`,

  // The agent's question in the middle of its work.
  needsInput: 'Needs your input',
  yourAnswer: 'Your answer',
  skip: 'Skip',
  youAnswered: (answer: string) => `You answered: ${answer}`,
  questionSkipped: 'You skipped this question.',
  questionExpired: 'No longer waiting for an answer.',

  // The agent's plan.
  plan: 'Plan',
  planProgress: (done: number, total: number) => `${done} of ${total} done`,
  planStepStatus: (status: string) =>
    ({
      done: 'Done',
      in_progress: 'In progress',
      skipped: 'Skipped',
    })[status] ?? 'Not started',

  // Voice.
  voiceAgent: (state: string) => `Voice agent: ${state}`,
};

/** The words the views show: `defaultAgentStrings`, or an app's own. */
export type AgentStrings = {
  readonly [
    Key in keyof typeof defaultAgentStrings
  ]: (typeof defaultAgentStrings)[Key];
};

const AgentStringsContext =
  createMergedContext<AgentStrings>(defaultAgentStrings);

export type AgentStringsProviderProps = {
  /** The strings to change. The rest stay those of the nearest provider, else English. */
  strings: Partial<AgentStrings>;
  children?: ReactNode;
};

/**
 * Changes the words the views inside it show, such as to another language:
 *
 * ```tsx
 * <AgentStringsProvider strings={{ send: "Envoyer", thinkingFor: (d) => `Réflexion… ${d}` }}>
 *   <AgentSessionView state={state} />
 * </AgentStringsProvider>
 * ```
 */
export const AgentStringsProvider = ({
  children,
  strings,
}: AgentStringsProviderProps) => (
  <AgentStringsContext.Provider value={strings}>
    {children}
  </AgentStringsContext.Provider>
);

/** The words the views show here, for a view of the app's own beside them. */
export const useAgentStrings = (): AgentStrings =>
  AgentStringsContext.useValue();
