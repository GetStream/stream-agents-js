import {
  coreAgentStrings,
  createMergedContext,
} from '@stream-io/stream-agents/react';
import type { ReactNode } from 'react';

/**
 * Every word the views show, in English: the counterpart of `L10n` in iOS's `StreamAgentsUI`.
 * A string that takes a value is a function of it. Pass the ones to change, in any language, to
 * `AgentStringsProvider`. Most are `coreAgentStrings`, which the React views show too.
 */
export const defaultAgentStrings = {
  ...coreAgentStrings,

  // The composer: its menu, its main button and dictation.
  camera: 'Camera',
  startVoice: 'Start voice mode',
  cancelDictation: 'Cancel dictation',
  transcribing: 'Transcribing…',
  speechRecognitionDenied:
    "Dictation isn't allowed. Allow the microphone and speech recognition in Settings.",

  // The starters of an empty conversation.
  showAllSuggestions: 'Shows all the suggestions',

  // Messages.
  unsupportedStep: "A step this app version can't show",
  play: 'Play',
  pause: 'Pause',

  // Voice.
  // A voice visualization's accessibility label, with what the agent is doing as its value.
  voiceAgentLabel: 'Voice agent',
  microphoneNeeded: 'Microphone permission is required to talk to the agent.',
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
