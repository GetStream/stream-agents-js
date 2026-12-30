import {
  type ToolApprovalRequest,
  UserQuestions,
} from '@stream-io/stream-agents';
import { browserCamera } from '@stream-io/stream-agents';
import { VoiceState } from '@stream-io/stream-agents/voice';
import { act, StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  useAudioLevel,
  type VoiceAgentState,
  VoiceCameraPreview,
  VoiceCaptions,
  VoiceControls,
  type VoiceControlsProps,
  VoiceGlow,
  VoiceIndicator,
  VoiceToolApprovalCard,
  VoiceView,
  type VoiceVisual,
} from '../src/voice.js';
import { toolCall } from './fixtures.js';
import { SET_BY_THE_VIEWS } from './glowProperties.js';
import {
  buttonsNamed,
  byLabel,
  click,
  queryByLabel,
  render,
  waitFor,
} from './render.js';

const STATES: readonly [VoiceAgentState, string][] = [
  ['idle', 'Ready'],
  ['connecting', 'Connecting'],
  ['listening', 'Listening'],
  ['thinking', 'Thinking'],
  ['speaking', 'Speaking'],
];

const visualOf = (container: HTMLElement) => {
  const visuals = container.querySelectorAll('[role="img"]');
  expect(visuals).toHaveLength(1);
  return visuals[0] as HTMLElement;
};

describe('VoiceIndicator', () => {
  it.each<[VoiceVisual, string]>([
    ['glow', 'str-agents__voice-glow'],
    ['wave', 'str-agents__voice-wave'],
  ])(
    'draws the %s for each state, named for it, without starting over',
    (visual, block) => {
      const { container, rerender } = render(
        <VoiceIndicator label="Ready" state="idle" visual={visual} />,
      );
      const first = visualOf(container);

      for (const [state, label] of STATES) {
        rerender(
          <VoiceIndicator label={label} state={state} visual={visual} />,
        );
        const shown = visualOf(container);

        expect(shown.classList.contains(block)).toBe(true);
        expect(shown.dataset.state).toBe(state);
        expect(shown.getAttribute('aria-label')).toBe(`Voice agent: ${label}`);
        expect(
          container.querySelector('.str-agents__voice-indicator__label')
            ?.textContent,
        ).toBe(label);
        // The same element: a new state eases the motion it has, rather than drawing a new visual.
        expect(shown).toBe(first);
      }
    },
  );

  it('draws the glow in CSS where the browser has no WebGL', () => {
    const { container } = render(<VoiceIndicator label="" state="speaking" />);

    expect(visualOf(container).dataset.rendering).toBe('css');
  });

  it('leaves the label out when asked to', () => {
    const { container } = render(
      <VoiceIndicator
        label="Listening"
        showStatusLabel={false}
        state="listening"
      />,
    );

    expect(
      container.querySelector('.str-agents__voice-indicator__label'),
    ).toBeNull();
  });
});

describe('VoiceGlow', () => {
  it('sets on its elements every custom property the stylesheet leaves to it', async () => {
    const { container } = render(
      <VoiceGlow audioLevel={() => 0.5} rendering="css" state="speaking" />,
    );
    const setProperties = () =>
      new Set(
        [...container.querySelectorAll<HTMLElement>('[style]')].flatMap(
          (element) =>
            [
              ...(element.getAttribute('style') ?? '').matchAll(
                /(--str-agents__[\w-]+)\s*:/g,
              ),
            ].map((match) => match[1] ?? ''),
        ),
      );

    // A property the stylesheet reads that no view sets would leave the glow unpainted.
    await waitFor(() =>
      expect(
        [...SET_BY_THE_VIEWS].filter((name) => !setProperties().has(name)),
      ).toEqual([]),
    );
  });
});

describe("the indicator's size", () => {
  const sizeOf = (container: HTMLElement) =>
    (container.firstElementChild as HTMLElement).style.getPropertyValue(
      '--str-agents__voice-indicator-size',
    );

  it("is the stylesheet's, or the one given", () => {
    const { container, rerender } = render(
      <VoiceIndicator label="Ready" state="idle" />,
    );
    expect(sizeOf(container)).toBe('');
    rerender(<VoiceIndicator label="Ready" size={40} state="idle" />);
    expect(sizeOf(container)).toBe('40px');
  });
});

describe('VoiceControls', () => {
  const Call = ({ failed = false }: { failed?: boolean }) => {
    const [isActive, setActive] = useState(false);
    const [isMuted, setMuted] = useState(false);
    return (
      <VoiceControls
        canMute={isActive}
        failed={failed}
        isActive={isActive}
        isMuted={isMuted}
        onHangUp={() => setActive(false)}
        onStart={() => setActive(true)}
        onToggleMute={() => setMuted((muted) => !muted)}
      />
    );
  };

  it('starts the call, mutes and unmutes the microphone, and hangs up', () => {
    const { container } = render(<Call />);
    expect(byLabel(container, 'Start voice call').textContent).toBe('Talk');
    expect(queryByLabel(container, 'Hang up')).toBeUndefined();

    click(byLabel(container, 'Start voice call'));
    const mute = byLabel(container, 'Mute microphone');
    expect(mute.getAttribute('aria-pressed')).toBe('false');
    expect(queryByLabel(container, 'Start voice call')).toBeUndefined();

    click(mute);
    expect(
      byLabel(container, 'Unmute microphone').getAttribute('aria-pressed'),
    ).toBe('true');

    click(byLabel(container, 'Hang up'));
    expect(byLabel(container, 'Start voice call')).toBeTruthy();
    expect(queryByLabel(container, 'Unmute microphone')).toBeUndefined();
  });

  it('offers to retry once joining failed', () => {
    const { container } = render(<Call failed />);

    expect(byLabel(container, 'Retry voice call').textContent).toBe('Retry');
  });

  it('offers no call to start once its session has ended', () => {
    const { container } = render(
      <VoiceControls
        canMute={false}
        canStart={false}
        failed={false}
        isActive={false}
        isMuted={false}
        onHangUp={() => undefined}
        onStart={() => undefined}
        onToggleMute={() => undefined}
      />,
    );

    expect(
      (byLabel(container, 'Start voice call') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows a camera button beside mute only when it can be toggled, off until the call can be muted', () => {
    const toggled: string[] = [];
    const controls = (canMute: boolean, isCameraEnabled: boolean) => (
      <VoiceControls
        canMute={canMute}
        failed={false}
        isActive
        isCameraEnabled={isCameraEnabled}
        isMuted={false}
        onHangUp={() => undefined}
        onStart={() => undefined}
        onToggleCamera={() => toggled.push('camera')}
        onToggleMute={() => undefined}
      />
    );
    const { container, rerender } = render(controls(false, false));
    const off = byLabel(container, 'Turn camera on') as HTMLButtonElement;
    expect(off.disabled).toBe(true);
    expect(off.getAttribute('aria-pressed')).toBe('false');

    rerender(controls(true, false));
    click(byLabel(container, 'Turn camera on'));
    expect(toggled).toEqual(['camera']);

    rerender(controls(true, true));
    expect(
      byLabel(container, 'Turn camera off').getAttribute('aria-pressed'),
    ).toBe('true');

    const without = render(
      <VoiceControls
        canMute
        failed={false}
        isActive
        isMuted={false}
        onHangUp={() => undefined}
        onStart={() => undefined}
        onToggleMute={() => undefined}
      />,
    ).container;
    expect(queryByLabel(without, 'Turn camera on')).toBeUndefined();
  });

  describe('the way to the chat', () => {
    const opened: string[] = [];
    const controls = (props: Partial<VoiceControlsProps>) => (
      <VoiceControls
        canMute
        failed={false}
        isActive
        isMuted={false}
        onHangUp={() => undefined}
        onStart={() => undefined}
        onToggleCamera={() => undefined}
        onToggleMute={() => undefined}
        {...props}
      />
    );
    const onOpenChat = () => opened.push('chat');
    const badgeOf = (container: HTMLElement) =>
      container.querySelector('.str-agents__voice-controls__badge')
        ?.textContent;

    it('is between the camera and hang up, with how many answers wait there', () => {
      const { container } = render(controls({ chatBadge: 3, onOpenChat }));
      expect(
        [...container.querySelectorAll('button')].map((button) =>
          button.getAttribute('aria-label'),
        ),
      ).toEqual(['Mute microphone', 'Turn camera on', 'Open chat', 'Hang up']);
      expect(badgeOf(container)).toBe('3');
      click(byLabel(container, 'Open chat'));
      expect(opened).toEqual(['chat']);
    });

    it('has no badge while nothing waits', () => {
      const { container, rerender } = render(controls({ onOpenChat }));
      expect(badgeOf(container)).toBeUndefined();
      rerender(controls({ chatBadge: 0, onOpenChat }));
      expect(badgeOf(container)).toBeUndefined();
    });

    it('is not there without a chat to open, and waits for the call', () => {
      const { container, rerender } = render(controls({}));
      expect(queryByLabel(container, 'Open chat')).toBeUndefined();
      rerender(
        controls({ canOpenChat: false, canUseCamera: false, onOpenChat }),
      );
      expect(byLabel(container, 'Open chat')).toHaveProperty('disabled', true);
      expect(byLabel(container, 'Turn camera on')).toHaveProperty(
        'disabled',
        true,
      );
      expect(byLabel(container, 'Mute microphone')).toHaveProperty(
        'disabled',
        false,
      );
    });
  });

  it('keeps the microphone button off until the call can be muted', () => {
    const { container } = render(
      <VoiceControls
        canMute={false}
        failed={false}
        isActive
        isMuted={false}
        onHangUp={() => undefined}
        onStart={() => undefined}
        onToggleMute={() => undefined}
      />,
    );

    expect(
      (byLabel(container, 'Mute microphone') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((byLabel(container, 'Hang up') as HTMLButtonElement).disabled).toBe(
      false,
    );
  });
});

describe('VoiceCaptions', () => {
  const textOf = (container: HTMLElement) =>
    container.querySelector('.str-agents__voice-captions__text') as HTMLElement;

  it("shows the person's words apart from the agent's", () => {
    const { container, rerender } = render(
      <VoiceCaptions
        caption={{ text: "What's this?", isPerson: true, isVisible: true }}
      />,
    );
    expect(textOf(container).textContent).toBe("What's this?");
    expect(
      textOf(container).classList.contains(
        'str-agents__voice-captions__text--person',
      ),
    ).toBe(true);

    rerender(
      <VoiceCaptions
        caption={{ text: 'A heron.', isPerson: false, isVisible: true }}
      />,
    );
    expect(textOf(container).textContent).toBe('A heron.');
    expect(
      textOf(container).classList.contains(
        'str-agents__voice-captions__text--person',
      ),
    ).toBe(false);
  });

  it('shows what is said in place of the status, and announces only the status', () => {
    const said = { text: 'A heron.', isPerson: false };
    const announced = (container: HTMLElement) =>
      container.querySelector('[role="status"]')?.textContent ?? '';
    const { container, rerender } = render(
      <VoiceCaptions
        caption={{ ...said, isVisible: true }}
        status="Thinking..."
      />,
    );
    expect(container.textContent).toBe('A heron.');
    expect(announced(container)).toBe('');

    rerender(
      <VoiceCaptions
        caption={{ ...said, isVisible: false }}
        status="Thinking..."
      />,
    );
    expect(container.textContent).toBe('Thinking...');
    expect(announced(container)).toBe('Thinking...');

    rerender(<VoiceCaptions caption={undefined} />);
    expect(container.textContent).toBe('');
  });

  it('fades a caption out without dropping its words mid-fade', () => {
    const { container } = render(
      <VoiceCaptions
        caption={{ text: 'A heron.', isPerson: false, isVisible: false }}
      />,
    );

    expect(
      textOf(container).classList.contains(
        'str-agents__voice-captions__text--visible',
      ),
    ).toBe(false);
    expect(textOf(container).textContent).toBe('A heron.');
  });
});

describe('VoiceToolApprovalCard', () => {
  const request: ToolApprovalRequest = {
    id: 'call-1',
    name: 'share_location',
    arguments: '{}',
    approval: {
      title: 'Share your location?',
      message: 'Your city only.',
      allowTitle: 'Share',
      declineTitle: 'Not now',
    },
    reason: 'to find a table nearby',
  };

  const Asking = ({ failed = false }: { failed?: boolean }) => {
    const [answer, setAnswer] = useState<boolean>();
    if (answer !== undefined) return <p>{answer ? 'allowed' : 'declined'}</p>;
    return (
      <VoiceToolApprovalCard
        approval={{ request, isSending: false, failed }}
        onDecide={setAnswer}
      />
    );
  };

  it("asks the tool's question with the agent's reason and its own answers", () => {
    const { container } = render(<Asking />);

    expect(container.textContent).toContain('Share your location?');
    expect(container.textContent).toContain('To find a table nearby.');
    expect(container.textContent).toContain('Your city only.');
    expect(buttonsNamed(container, 'Share')).toHaveLength(1);

    click(buttonsNamed(container, 'Not now')[0]!);
    expect(container.textContent).toBe('declined');
  });

  it('asks on a call with a hand, and the refusal first', () => {
    const { container } = render(<Asking />);

    expect(
      [...container.querySelectorAll('button')].map(
        (button) => button.textContent,
      ),
    ).toEqual(['Not now', 'Share']);
    expect(
      container.querySelector('.str-agents__icon--hand-raised-fill'),
    ).not.toBeNull();
  });

  it('says an answer was not sent and lets the person answer again', () => {
    const { container } = render(<Asking failed />);

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Your answer couldn't be sent. Try again.",
    );
    expect(
      (buttonsNamed(container, 'Share')[0] as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});

describe('useAudioLevel', () => {
  it('reads no level without a stream', () => {
    let read: (() => number | null) | undefined;
    const Reader = () => {
      read = useAudioLevel(null);
      return null;
    };
    render(<Reader />);

    expect(read?.()).toBeNull();
  });
});

describe('VoiceView', () => {
  const request: ToolApprovalRequest = {
    id: 'call-1',
    name: 'share_location',
    arguments: '{}',
    approval: {
      title: 'Share your location?',
      allowTitle: 'Share',
      declineTitle: 'Not now',
    },
    reason: '',
  };

  it('shows what the agent is doing, says what failed, and starts, answers and hangs up through the voice state', () => {
    const told: string[] = [];
    const voice = VoiceState.preview({
      phase: { kind: 'idle' },
      onStart: () => told.push('start'),
      onHangUp: () => told.push('hang up'),
      onDecideTool: (id, allowed) => told.push(`${id} ${allowed}`),
    });
    const { container } = render(<VoiceView voice={voice} />);
    expect(queryByLabel(container, 'Hang up')).toBeUndefined();

    click(byLabel(container, 'Start voice call'));
    expect(visualOf(container).getAttribute('aria-label')).toContain(
      'Listening',
    );

    click(byLabel(container, 'Hang up'));
    expect(byLabel(container, 'Start voice call')).toBeTruthy();
    expect(told).toEqual(['start', 'hang up']);

    const asking = VoiceState.preview({
      phase: { kind: 'working', skills: ['trip_planning'] },
      pendingApproval: { request, isSending: false, failed: false },
      error: {
        kind: 'agent',
        failure: { message: '', code: '', context: 'stt', at: 0 },
      },
      onDecideTool: (id, allowed) => told.push(`${id} ${allowed}`),
    });
    const shown = render(<VoiceView voice={asking} />).container;
    expect(shown.querySelector('[role="status"]')?.textContent).toBe(
      'Working on trip planning',
    );
    expect(
      shown.querySelector('.str-agents__voice__failure')?.textContent,
    ).toContain("can't hear you");

    click(buttonsNamed(shown, 'Share')[0]!);
    expect(told).toEqual(['start', 'hang up', 'call-1 true']);
  });

  it('shows the tools the agent calls, as the chat does, and nothing for none', () => {
    const calling = VoiceState.preview({
      toolCalls: [
        toolCall({
          id: 'c1',
          title: 'Looking up your order',
          status: 'completed',
          durationMs: 840,
        }),
        toolCall({
          id: 'c2',
          title: 'Checking stock',
          status: 'failed',
          detail: 'No network',
        }),
      ],
    });
    const rows = render(
      <VoiceView voice={calling} />,
    ).container.querySelectorAll(
      '.str-agents__voice__tool-calls .str-agents__tool-call',
    );
    expect(
      [...rows].map((row) => [
        row.getAttribute('data-status'),
        row.textContent,
      ]),
    ).toEqual([
      ['completed', 'Looking up your order0.8s'],
      ['failed', "Checking stockDidn't completeDetailsNo network"],
    ]);

    const quiet = render(<VoiceView voice={VoiceState.preview()} />).container;
    expect(quiet.querySelector('.str-agents__voice__tool-calls')).toBeNull();
  });

  it('shows the question the agent waits on over the call, and puts it away once answered', async () => {
    const questions = new UserQuestions();
    const answered = Promise.resolve(
      questions.tool().run(
        {
          question: 'Which cuisine?',
          kind: 'single_choice',
          options: ['Thai', 'Italian'],
        },
        {
          id: 'q1',
          turnId: 't1',
          signal: new AbortController().signal,
        } as never,
      ),
    );
    const { container } = render(
      <VoiceView questions={questions} voice={VoiceState.preview()} />,
    );

    const card = container.querySelector('.str-agents__voice-question');
    expect(card?.textContent).toContain('Which cuisine?');
    click(buttonsNamed(container, 'Italian')[0]!);

    await expect(answered).resolves.toBeTruthy();
    await waitFor(() =>
      expect(container.querySelector('.str-agents__voice-question')).toBeNull(),
    );
    expect(questions.state.getLatestValue().asked['q1']?.answer).toEqual({
      skipped: false,
      choices: ['Italian'],
      text: undefined,
    });
  });

  it('offers no call to start once its voice can start none', () => {
    const voice = VoiceState.preview({
      phase: { kind: 'idle' },
      canStart: false,
    });
    const { container } = render(<VoiceView voice={voice} />);

    expect(
      (byLabel(container, 'Start voice call') as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('turns the camera on and off with `camera`, showing what it shows meanwhile, and has no button without it', () => {
    const voice = VoiceState.preview({ phase: { kind: 'listening' } });
    const { container } = render(<VoiceView camera voice={voice} />);
    expect(container.querySelector('video')).toBeNull();

    const stream = new MediaStream();
    browserCamera().preview.next({ stream, mirrored: true });
    try {
      click(byLabel(container, 'Turn camera on'));
      const video = container.querySelector('video');
      expect(video?.className).toContain(
        'str-agents__camera-preview--mirrored',
      );
      expect(video?.srcObject).toBe(stream);
      expect(video?.muted).toBe(true);
      expect(video?.getAttribute('aria-hidden')).toBe('true');

      click(byLabel(container, 'Turn camera off'));
      expect(container.querySelector('video')).toBeNull();
    } finally {
      browserCamera().preview.next({ stream: undefined, mirrored: false });
    }

    const plain = render(<VoiceView voice={voice} />).container;
    expect(queryByLabel(plain, 'Turn camera on')).toBeUndefined();
  });

  it('takes the camera back when its button is clicked while it is coming on', () => {
    const voice = VoiceState.preview({ phase: { kind: 'listening' } });
    const told: boolean[] = [];
    voice.setCameraEnabled = (enabled) => void told.push(enabled);
    const { container } = render(<VoiceView camera voice={voice} />);

    act(() =>
      voice.state.next({
        ...voice.state.getLatestValue(),
        isCameraStarting: true,
      }),
    );
    click(byLabel(container, 'Turn camera off'));
    expect(told).toEqual([false]);
  });

  it('offers to play the agent while the browser blocks its audio, and stops once it plays', () => {
    const voice = VoiceState.preview({ phase: { kind: 'speaking' } });
    const { container } = render(<VoiceView voice={voice} />);
    expect(buttonsNamed(container, 'Tap to hear the agent')).toHaveLength(0);

    act(() => voice.state.partialNext({ isAudioBlocked: true }));
    click(buttonsNamed(container, 'Tap to hear the agent')[0]!);

    expect(voice.state.getLatestValue().isAudioBlocked).toBe(false);
    expect(buttonsNamed(container, 'Tap to hear the agent')).toHaveLength(0);
  });

  it('plays nothing itself: the call plays the agent', () => {
    const { container } = render(
      <VoiceView voice={VoiceState.preview({ phase: { kind: 'speaking' } })} />,
    );
    expect(container.querySelector('audio')).toBeNull();
  });

  it('offers to retry once the call failed', () => {
    const voice = VoiceState.preview({ phase: { kind: 'failed' } });
    const { container } = render(<VoiceView voice={voice} />);

    expect(byLabel(container, 'Retry voice call').textContent).toBe('Retry');
  });
});

describe('the call screen', () => {
  const waiting = { turnId: 't1', count: 1, options: 3 };
  const statusOf = (container: HTMLElement) =>
    container.querySelector('[role="status"]')?.textContent;

  it('says who is on the call and for how long, and Connecting... before', () => {
    const on = VoiceState.preview({ joinedAt: Date.now() - 42_000 });
    const top = (container: HTMLElement) =>
      container.querySelector('.str-agents__voice__top-bar');
    expect(top(render(<VoiceView voice={on} />).container)?.textContent).toBe(
      'AssistantVoice chat · 00:42',
    );

    const joining = VoiceState.preview({
      phase: { kind: 'connecting' },
      isCallJoined: false,
    });
    const { container } = render(
      <VoiceView onOpenChat={() => undefined} title="Juno" voice={joining} />,
    );
    expect(top(container)?.textContent).toBe('JunoConnecting...');
    expect(statusOf(container)).toBe('Connecting...');
    expect(byLabel(container, 'Mute microphone')).toHaveProperty(
      'disabled',
      false,
    );
    expect(byLabel(container, 'Open chat')).toHaveProperty('disabled', true);
  });

  it('has no header when its slot shows none', () => {
    const { container } = render(
      <VoiceView
        viewFactory={{ TopBar: () => null }}
        voice={VoiceState.preview()}
      />,
    );
    expect(container.querySelector('.str-agents__voice__top-bar')).toBeNull();
  });

  it("says what the call is doing in place of the person's words, once they stopped", () => {
    const voice = VoiceState.preview({ phase: { kind: 'listening' } });
    const { container } = render(<VoiceView voice={voice} />);
    expect(statusOf(container)).toBe('');

    act(() => voice.setMuted(true));
    expect(statusOf(container)).toBe("You're muted");
    act(() => voice.setMuted(false));

    act(() => voice.state.partialNext({ phase: { kind: 'thinking' } }));
    expect(statusOf(container)).toBe('Thinking...');

    const said = { text: 'A table for two', isVisible: true };
    act(() =>
      voice.state.partialNext({
        caption: { ...said, isPerson: true },
        phase: { kind: 'speaking' },
      }),
    );
    expect(statusOf(container)).toBe('Thinking...');
    expect(container.textContent).not.toContain('A table for two');

    act(() =>
      voice.state.partialNext({ caption: { ...said, isPerson: false } }),
    );
    expect(statusOf(container)).toBe('');
    expect(container.textContent).toContain('A table for two');
  });

  it('opens the chat at what waits there, and counts it as seen', () => {
    const opened: unknown[] = [];
    const voice = VoiceState.preview();
    const seen = vi.spyOn(voice, 'markChatSeen');
    const { container } = render(
      <VoiceView onOpenChat={(at) => opened.push(at)} voice={voice} />,
    );
    // The chat was in front of the person until now.
    expect(seen).toHaveBeenCalledTimes(1);
    act(() => voice.state.partialNext({ waitingInChat: waiting }));
    expect(
      container.querySelector('.str-agents__voice-controls__badge')
        ?.textContent,
    ).toBe('1');

    seen.mockClear();
    click(buttonsNamed(container, "I've put 3 options in the chat")[0]!);
    expect(opened).toEqual([waiting]);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(
      buttonsNamed(container, "I've put 3 options in the chat"),
    ).toHaveLength(0);

    click(byLabel(container, 'Open chat'));
    expect(opened).toEqual([waiting, undefined]);
  });

  it('says that something waits when it cannot say how many options', () => {
    const voice = VoiceState.preview();
    const { container } = render(
      <VoiceView onOpenChat={() => undefined} voice={voice} />,
    );
    act(() =>
      voice.state.partialNext({
        waitingInChat: { turnId: 't1', count: 2, options: undefined },
      }),
    );
    expect(
      buttonsNamed(container, "I've put something in the chat"),
    ).toHaveLength(1);
    expect(
      container.querySelector('.str-agents__voice-controls__badge')
        ?.textContent,
    ).toBe('2');
  });

  it('has no way to the chat without `onOpenChat`', () => {
    const voice = VoiceState.preview();
    const { container } = render(<VoiceView voice={voice} />);
    act(() => voice.state.partialNext({ waitingInChat: waiting }));
    expect(queryByLabel(container, 'Open chat')).toBeUndefined();
    expect(container.textContent).not.toContain('in the chat');
  });

  it('declines what a tool still asks as the person hangs up', () => {
    const told: string[] = [];
    const voice = VoiceState.preview({
      pendingApproval: {
        request: {
          id: 'call-1',
          name: 'share_location',
          arguments: '{}',
          approval: { title: 'Share your location?' },
          reason: '',
        },
        isSending: false,
        failed: false,
      },
      onDecideTool: (id, allowed) => told.push(`${id} ${allowed}`),
      onHangUp: () => told.push('hang up'),
    });
    const { container } = render(
      <VoiceView onHangUp={() => told.push('told')} voice={voice} />,
    );
    click(byLabel(container, 'Hang up'));
    expect(told).toEqual(['call-1 false', 'hang up', 'told']);
  });

  it('closes once as the call is over, and never for one that was not up', () => {
    const closed: string[] = [];
    const voice = VoiceState.preview();
    render(
      <StrictMode>
        <VoiceView onClose={() => closed.push('close')} voice={voice} />
      </StrictMode>,
    );
    act(() => voice.hangUp());
    act(() => voice.state.partialNext({ isMuted: true }));
    expect(closed).toEqual(['close']);

    render(
      <VoiceView
        onClose={() => closed.push('idle')}
        voice={VoiceState.preview({ phase: { kind: 'idle' } })}
      />,
    );
    expect(closed).toEqual(['close']);
  });

  it('stays open with the reason: to retry once it failed, and to go on without a microphone', () => {
    const error = {
      kind: 'agent',
      failure: { message: '', code: '', context: 'stt', at: 0 },
    } as const;
    const failed = render(
      <VoiceView
        voice={VoiceState.preview({ error, phase: { kind: 'failed' } })}
      />,
    ).container;
    expect(failed.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(byLabel(failed, 'Retry voice call')).toBeTruthy();

    const closed: string[] = [];
    const voice = VoiceState.preview();
    const { container } = render(
      <VoiceView onClose={() => closed.push('close')} voice={voice} />,
    );
    act(() => voice.state.partialNext({ error }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(byLabel(container, 'Hang up')).toBeTruthy();
    expect(closed).toEqual([]);
  });

  it('stays with the reason when the call could not be joined, and leads back to the chat', () => {
    const told: string[] = [];
    const show = (onOpenChat?: () => void) => {
      const voice = VoiceState.preview({
        isCallJoined: false,
        phase: { kind: 'connecting' },
      });
      const { container } = render(
        <VoiceView
          onClose={() => told.push('close')}
          onOpenChat={onOpenChat}
          voice={voice}
        />,
      );
      act(() =>
        voice.state.partialNext({
          error: {
            kind: 'agent',
            failure: { message: '', code: '', context: 'stt', at: 0 },
          },
          isActive: false,
          phase: { kind: 'failed' },
        }),
      );
      return container;
    };
    const container = show();
    expect(container.querySelector('[role="alert"]')?.textContent).toBeTruthy();
    expect(byLabel(container, 'Retry voice call')).toBeTruthy();
    expect(told).toEqual([]);
    // With no chat button of its own, there would be no way out.
    click(byLabel(container, 'Open chat'));
    expect(told).toEqual(['close']);

    click(
      byLabel(
        show(() => told.push('chat')),
        'Open chat',
      ),
    );
    expect(told).toEqual(['close', 'chat']);
  });
});

describe('VoiceCameraPreview', () => {
  afterEach(() => {
    act(() =>
      browserCamera().preview.next({ stream: undefined, mirrored: false }),
    );
  });

  it('draws nothing while the camera is off, and the page camera unmirrored for a back lens', () => {
    const voice = VoiceState.preview();
    const stream = new MediaStream();
    browserCamera().preview.next({ stream, mirrored: false });
    const { container } = render(<VoiceCameraPreview voice={voice} />);
    expect(container.querySelector('video')).toBeNull();

    act(() => voice.setCameraEnabled(true));
    const video = container.querySelector('video');
    expect(video?.srcObject).toBe(stream);
    expect(video?.className).not.toContain('--mirrored');
  });
});
