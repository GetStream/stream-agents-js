import type { ReasoningPart } from '@stream-io/stream-agents/chat';
import { render, screen } from '@testing-library/react-native';

import { AgentTranslationProvider } from '../src/i18n';
import { StreamingReasoningView } from '../src/reasoning/StreamingReasoningView';
import { AIToolCallView } from '../src/tools/AIToolCallView';
import { toolCall } from './fixtures';

const round: ReasoningPart = {
  type: 'reasoning',
  id: 'r1',
  text: 'The whole thought',
  summary: undefined,
  isStreaming: false,
  durationMs: 65_000,
};

describe('durations', () => {
  it("are written in the views' language", async () => {
    render(
      <AgentTranslationProvider language="de">
        <AIToolCallView
          part={toolCall({ status: 'completed', durationMs: 420 })}
        />
        <StreamingReasoningView part={round} />
      </AgentTranslationProvider>,
    );

    expect(await screen.findByText('· 0,4 Sek.')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Thought for 1 Min. 5 Sek.' }),
    ).toBeTruthy();
  });

  it("are written in the device's locale without a provider", () => {
    render(
      <AIToolCallView
        part={toolCall({ status: 'completed', durationMs: 65_000 })}
      />,
    );
    expect(screen.getByText('· 1m 5s')).toBeTruthy();

    render(<StreamingReasoningView part={round} />);
    expect(
      screen.getByRole('button', { name: 'Thought for 1m 5s' }),
    ).toBeTruthy();
  });
});
