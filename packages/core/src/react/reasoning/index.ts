// What the React views share for a round of the model's thinking: its clock, its header and its state.
export { headingsAsBold, splitReasoningParagraphs } from './text.js';
export {
  type ReasoningState,
  type ReasoningStateProps,
  useReasoningState,
  useTextReveal,
} from './hooks.js';
export {
  AIThinkingClock,
  type AIThinkingTurn,
  AIThinkingTurnContext,
  useAIThinkingTurn,
} from './thinkingClock.js';
