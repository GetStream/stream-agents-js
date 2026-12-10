import { useStateStore } from '@stream-io/stream-agents/react';

import { dictationStore, type DictationStoreState } from './store';

const selector = ({ transcript }: DictationStoreState) => ({
  transcript,
});

export const useDictationTranscript = () =>
  useStateStore(dictationStore, selector);
