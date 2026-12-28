import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useDictation } from '../src/composer/useDictation.js';
import {
  installFakeSpeechRecognition,
  latestRecognition,
  uninstallFakeSpeechRecognition,
} from './fakeSpeechRecognition.js';
import { byLabel, click, render } from './render.js';

const Dictation = ({ how }: { how: 'stop' | 'cancel' }) => {
  const dictation = useDictation({ onStart: () => dictation[how]() });
  return <button aria-label="Dictate" onClick={dictation.start} />;
};

describe('useDictation', () => {
  beforeEach(() => installFakeSpeechRecognition());
  afterEach(uninstallFakeSpeechRecognition);

  // As a call that starts then does, before React has rendered that it listens.
  it('stops or cancels right as the browser starts listening', async () => {
    const stopped = render(<Dictation how="stop" />);
    await click(byLabel(stopped.container, 'Dictate'));
    expect(latestRecognition().stops).toBe(1);

    const cancelled = render(<Dictation how="cancel" />);
    await click(byLabel(cancelled.container, 'Dictate'));
    expect(latestRecognition().aborts).toBe(1);
  });
});
