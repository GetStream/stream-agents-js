// What the React views share for a round of the model's thinking: its clock, its header and its state.
export {
  headingsAsBold,
  type ReasoningState,
  type ReasoningStateProps,
  splitReasoningParagraphs,
  useReasoningState,
  useTextReveal,
} from './reasoning.js';
export {
  AIThinkingClock,
  type AIThinkingTurn,
  AIThinkingTurnContext,
  useAIThinkingTurn,
} from './thinkingClock.js';
