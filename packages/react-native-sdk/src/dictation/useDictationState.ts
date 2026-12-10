import { useStateStore } from '@stream-io/stream-agents/react';

import { dictationStore, type DictationStoreState } from './store';

const selector = ({
  state,
  isRecording,
  error,
  source,
}: DictationStoreState) => ({
  state,
  isRecording,
  error,
  source,
});

export const useDictationState = () => useStateStore(dictationStore, selector);
