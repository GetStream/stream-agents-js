import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AgentHistoryLayout,
  AgentHistoryToggle,
  SpeechToTextButton,
  StreamingReasoningView,
} from '../src/index.js';
import {
  installFakeSpeechRecognition,
  uninstallFakeSpeechRecognition,
} from './fakeSpeechRecognition.js';
import { queryByLabel, waitFor } from './render.js';

describe('hydration', () => {
  afterEach(() => {
    uninstallFakeSpeechRecognition();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('hydrates server markup made without speech recognition in a browser that has it, then offers dictation', async () => {
    const ui = (
      <div>
        <StreamingReasoningView
          isThinking={false}
          summary="Checked the forecast"
          text="Check the forecast."
          duration={2}
        />
        <SpeechToTextButton onTranscript={() => undefined} />
      </div>
    );
    // The server: no speech recognition.
    const html = renderToString(ui);
    installFakeSpeechRecognition();
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.append(container);
    const mismatches: unknown[] = [];

    const root = await act(async () =>
      hydrateRoot(container, ui, {
        onRecoverableError: (error) => mismatches.push(error),
      }),
    );

    expect(mismatches).toEqual([]);
    await waitFor(() =>
      expect(queryByLabel(container, 'Start dictation')).toBeDefined(),
    );
    act(() => root.unmount());
  });

  it('hydrates the history layout, wide on the server, in a narrow window, then closes it', async () => {
    const ui = (
      <AgentHistoryLayout sidebar={<p>Past chats</p>}>
        <AgentHistoryToggle />
      </AgentHistoryLayout>
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(ui);
    document.body.append(container);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);
    const mismatches: unknown[] = [];

    const root = await act(async () =>
      hydrateRoot(container, ui, {
        onRecoverableError: (error) => mismatches.push(error),
      }),
    );

    expect(mismatches).toEqual([]);
    expect(queryByLabel(container, 'Open sidebar')).toBeDefined();
    act(() => root.unmount());
  });
});
