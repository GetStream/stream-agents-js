import { AgentSessionState } from '@stream-io/stream-agents/chat';
import { VoiceState } from '@stream-io/stream-agents/video';
import { describe, expect, it } from 'vitest';

import { useVoiceSwitch } from '../src/voice.js';
import { click, render } from './render.js';

const Switch = ({ state }: { state: AgentSessionState }) => {
  const { end, isVoiceShown, start, voice } = useVoiceSwitch(state);
  return (
    <>
      <output>{isVoiceShown ? 'voice' : 'text'}</output>
      <output data-voice={voice === undefined ? 'none' : 'some'} />
      <button onClick={start} type="button">
        Talk
      </button>
      <button onClick={end} type="button">
        Back
      </button>
    </>
  );
};

describe('useVoiceSwitch', () => {
  it("switches the conversation to voice on its own session's voice, and back to writing", () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const { container } = render(<Switch state={state} />);
    const shown = () => container.querySelector('output')?.textContent;
    const [talk, back] = container.querySelectorAll('button');

    expect(shown()).toBe('text');
    click(talk!);
    expect(shown()).toBe('voice');
    expect(
      container.querySelector('[data-voice]')?.getAttribute('data-voice'),
    ).toBe('some');

    click(back!);
    expect(shown()).toBe('text');
  });

  it('hangs up when the component holding it unmounts during voice mode', () => {
    const state = AgentSessionState.preview({ messages: [], reply: null });
    const hungUp: VoiceState[] = [];
    const real = VoiceState.prototype.hangUp;
    VoiceState.prototype.hangUp = function (this: VoiceState) {
      hungUp.push(this);
      real.call(this);
    };
    try {
      const { container, unmount } = render(<Switch state={state} />);
      click(container.querySelectorAll('button')[0]!);
      expect(hungUp).toHaveLength(0);
      unmount();
      expect(hungUp).toHaveLength(1);
    } finally {
      VoiceState.prototype.hangUp = real;
    }
  });
});
