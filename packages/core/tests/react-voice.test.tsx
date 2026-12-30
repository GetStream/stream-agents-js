import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { StrictMode } from 'react';

import type { AIToolCall } from '../src/agent-session/types.js';
import {
  callTimeOf,
  DEFAULT_LISTENING_COLORS,
  FALLBACK_COLOR,
  hangUpCall,
  MAXIMUM_COLORS,
  phaseLabel,
  shownOf,
  troubleOf,
  troubleText,
  useAutoStartOnce,
  useCallTime,
  useVoiceViewFactory,
  visualizationState,
  voiceIndicatorColors,
  voiceStateLabel,
  voiceToolApprovalOf,
  whenCallEnds,
} from '../src/react.js';
import { VoiceState } from '../src/voice.js';
import type { VoicePhase } from '../src/voice/presence.js';
import { hooked } from './hooked.js';
import { mounted } from './mounted.js';
import { english, translator } from './translate.js';

/** The voice words in another language, to tell they come from the dictionary and not the code. */
const german = await translator('de', {
  'voice.state.connecting.label': 'Verbinden',
  'voice.state.ready.label': 'Bereit',
  'voice.state.listening.label': 'Zuhören',
  'voice.state.thinking.label': 'Denken',
  'voice.state.speaking.label': 'Sprechen',
  'voice.state.workingOn.label': 'Arbeitet an {{ skills }}',
  'voice.trouble.failed.text': 'Etwas ist schiefgegangen.',
});

describe('the phase in words', () => {
  it('says what skills are working on, in words, and moves the visual as thinking', () => {
    const working = {
      kind: 'working',
      skills: ['trip_planning', 'recall'],
    } as const;

    assert.equal(
      phaseLabel(working, english),
      'Working on trip planning and recall',
    );
    assert.equal(
      phaseLabel(working, german, 'de'),
      'Arbeitet an trip planning und recall',
    );
    assert.equal(phaseLabel({ kind: 'ready' }, english), 'Ready');
    assert.equal(visualizationState(working), 'thinking');
    assert.equal(visualizationState({ kind: 'ready' }), 'idle');
  });

  it('names no phase while there is no call, and connects while one is joined', () => {
    assert.equal(phaseLabel({ kind: 'idle' }, english), '');
    assert.equal(phaseLabel({ kind: 'failed' }, english), '');
    assert.equal(phaseLabel({ kind: 'connecting' }, english), 'Connecting');
    assert.equal(visualizationState({ kind: 'connecting' }), 'connecting');
    assert.equal(visualizationState({ kind: 'failed' }), 'idle');
  });

  it("reads every phase's words from the dictionary it is given", () => {
    const phases: VoicePhase[] = [
      { kind: 'connecting' },
      { kind: 'ready' },
      { kind: 'listening' },
      { kind: 'thinking' },
      { kind: 'speaking' },
    ];
    assert.deepEqual(
      phases.map((phase) => phaseLabel(phase, german)),
      ['Verbinden', 'Bereit', 'Zuhören', 'Denken', 'Sprechen'],
    );
    assert.deepEqual(
      phases.map((phase) => visualizationState(phase)),
      ['connecting', 'idle', 'listening', 'thinking', 'speaking'],
    );
  });

  it('names each state of a visualization, idle as ready', () => {
    assert.equal(voiceStateLabel('idle', english), 'Ready');
    assert.equal(voiceStateLabel('thinking', english), 'Thinking');
    assert.deepEqual(
      (
        ['idle', 'connecting', 'listening', 'thinking', 'speaking'] as const
      ).map((state) => voiceStateLabel(state, german)),
      ['Bereit', 'Verbinden', 'Zuhören', 'Denken', 'Sprechen'],
    );
  });
});

describe('the trouble in words', () => {
  it('names the part of the agent that failed, in words the person needs', () => {
    assert.match(troubleText('stt', english), /can't hear you/);
    assert.match(troubleText('tts', english), /can't speak/);
    assert.equal(troubleText('sts', english), troubleText('llm', english));
    assert.equal(
      troubleText('', english),
      "Something went wrong on the agent's side.",
    );
    assert.equal(troubleText('vision', german), 'Etwas ist schiefgegangen.');
  });

  it("says a call's own error as it is, and an agent's failure by its part", () => {
    assert.equal(troubleOf(undefined, english), undefined);
    assert.equal(
      troubleOf(
        { kind: 'call', failure: { message: "Couldn't join the call." } },
        english,
      ),
      "Couldn't join the call.",
    );
    assert.equal(
      troubleOf({ kind: 'agent', failure: { context: 'tts' } }, english),
      troubleText('tts', english),
    );
  });
});

describe("the indicator's colors", () => {
  it("takes the listening colors while the person talks, and the agent's otherwise", () => {
    const own = ['#000000'];
    assert.equal(
      voiceIndicatorColors('listening', own, undefined),
      DEFAULT_LISTENING_COLORS,
    );
    assert.deepEqual(voiceIndicatorColors('listening', own, ['#ffffff']), [
      '#ffffff',
    ]);
    assert.equal(voiceIndicatorColors('speaking', own, ['#ffffff']), own);
    assert.equal(voiceIndicatorColors('idle', undefined, undefined), undefined);
  });

  it('keeps the defaults both views draw with', () => {
    assert.deepEqual(DEFAULT_LISTENING_COLORS, [
      '#ff5c3d',
      '#ff8a47',
      '#f5425c',
    ]);
    assert.ok(Object.isFrozen(DEFAULT_LISTENING_COLORS));
    assert.equal(MAXIMUM_COLORS, 5);
    assert.equal(FALLBACK_COLOR, '#005fff');
  });
});

describe("a tool's question over a call", () => {
  it("reads as the chat's approval card, unanswered", () => {
    const request = {
      id: 'call-1',
      name: 'share_location',
      arguments: '{}',
      approval: { title: 'Share your location?' },
      reason: '',
    };
    assert.deepEqual(
      voiceToolApprovalOf({ request, isSending: true, failed: false }),
      {
        id: 'call-1',
        title: 'Share your location?',
        message: '',
        reason: undefined,
        allowTitle: undefined,
        declineTitle: undefined,
        arguments: '{}',
        decision: undefined,
        isSending: true,
        failed: false,
      },
    );

    const asked = {
      ...request,
      approval: {
        title: 'Book it?',
        message: 'It costs $20.',
        allowTitle: 'Book',
        declineTitle: 'Not now',
      },
      reason: 'You asked for a table at eight.',
    };
    assert.deepEqual(
      voiceToolApprovalOf({ request: asked, isSending: false, failed: true }),
      {
        id: 'call-1',
        title: 'Book it?',
        message: 'It costs $20.',
        reason: 'You asked for a table at eight.',
        allowTitle: 'Book',
        declineTitle: 'Not now',
        arguments: '{}',
        decision: undefined,
        isSending: false,
        failed: true,
      },
    );
  });
});

describe('what a VoiceView shows', () => {
  const value = {
    phase: { kind: 'listening' } as VoicePhase,
    canStart: true,
    caption: { text: 'Hello', isPerson: true, isVisible: true },
    error: undefined,
    isActive: true,
    isCallJoined: true,
    isMuted: false,
    pendingApproval: undefined,
    toolCalls: [] as AIToolCall[],
    isCameraEnabled: true,
  };

  it('selects what the view draws, and leaves the rest of the state', () => {
    const call = { id: 'call' };
    const shown = shownOf({ ...value, call });
    assert.deepEqual(Object.keys(shown).sort(), [
      'call',
      'canStart',
      'caption',
      'error',
      'isActive',
      'isCallJoined',
      'isMuted',
      'pendingApproval',
      'phase',
      'toolCalls',
    ]);
    assert.equal(shown.call, call);
    assert.equal(shown.caption, value.caption);
    assert.equal(shown.phase, value.phase);
    assert.equal(shown.toolCalls, value.toolCalls);
    assert.equal('isCameraEnabled' in shown, false);
  });

  it('selects no call from a state that has none', () => {
    assert.equal(shownOf(value).call, undefined);
  });
});

describe('useAutoStartOnce', () => {
  /** A voice that counts its starts. */
  const counting = () => {
    const voice = { starts: 0, start: () => void voice.starts++ };
    return voice;
  };

  it('starts the call once as the view shows, however often it renders', async () => {
    const voice = counting();
    const view = hooked(
      ({ autoStart }: { autoStart: boolean }) =>
        useAutoStartOnce(voice, autoStart),
      { autoStart: true },
    );
    assert.equal(voice.starts, 1);
    view.rerender({ autoStart: true });
    view.rerender({ autoStart: false });
    view.rerender({ autoStart: true });
    assert.equal(voice.starts, 1);
    await view.unmount();
  });

  it('starts nothing without autoStart, and starts as it first turns on', async () => {
    const voice = counting();
    const view = hooked(
      ({ autoStart }: { autoStart: boolean }) =>
        useAutoStartOnce(voice, autoStart),
      { autoStart: false },
    );
    view.rerender({ autoStart: false });
    assert.equal(voice.starts, 0);
    view.rerender({ autoStart: true });
    assert.equal(voice.starts, 1);
    await view.unmount();
  });

  it('starts once under StrictMode, which runs each effect twice', async () => {
    const voice = counting();
    function Probe() {
      useAutoStartOnce(voice, true);
      return null;
    }
    const view = mounted(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    assert.equal(voice.starts, 1);
    await view.unmount();
  });

  it("starts a view's own start that answers a promise, such as one asking for the microphone", async () => {
    let starts = 0;
    const start = async () => {
      starts++;
    };
    const view = hooked(() => useAutoStartOnce({ start }, true), {});
    assert.equal(starts, 1);
    await view.unmount();
  });
});

describe('useVoiceViewFactory', () => {
  const defaults = Object.freeze({ TopBar: () => null, Captions: () => null });

  it('keeps the defaults when no slot changes', async () => {
    const view = hooked(() => useVoiceViewFactory(defaults, undefined), {});
    assert.equal(view.current, defaults);
    await view.unmount();
  });

  it('changes only the slots given, and keeps one factory while they stay the same', async () => {
    const Captions = () => null;
    const overrides = { Captions };
    const view = hooked(
      ({ viewFactory }: { viewFactory: Partial<typeof defaults> }) =>
        useVoiceViewFactory(defaults, viewFactory),
      {
        viewFactory: overrides,
      },
    );
    const first = view.current;
    assert.equal(first.Captions, Captions);
    assert.equal(first.TopBar, defaults.TopBar);
    view.rerender({ viewFactory: overrides });
    assert.equal(view.current, first);
    await view.unmount();
  });
});

describe('hangUpCall', () => {
  const hungUpWhile = (isSending: boolean) => {
    const did: unknown[] = [];
    const voice = VoiceState.preview({
      pendingApproval: {
        request: {
          id: 'c1',
          name: 'refund',
          arguments: '{}',
          approval: { title: 'Refund it?' },
          reason: '',
        },
        isSending,
        failed: false,
      },
      onDecideTool: (id, allowed) => did.push([id, allowed]),
      onHangUp: () => did.push('hangUp'),
    });
    hangUpCall(voice);
    return did;
  };

  it('declines a tool that still asks, so nothing runs that nobody allowed', () => {
    assert.deepEqual(hungUpWhile(false), [['c1', false], 'hangUp']);
  });

  it('leaves an answer on its way alone', () => {
    assert.deepEqual(hungUpWhile(true), ['hangUp']);
  });
});

describe('whenCallEnds', () => {
  const heard = (voice: VoiceState) => {
    let ends = 0;
    const stop = whenCallEnds(voice, () => (ends += 1));
    return { ends: () => ends, stop };
  };
  const connecting = () =>
    VoiceState.preview({ phase: { kind: 'connecting' }, isCallJoined: false });
  const joined = { isActive: true, isCallJoined: true } as const;
  const failed = {
    isActive: false,
    isCallJoined: false,
    phase: { kind: 'failed' },
  } as const;

  it('tells of a call that is over, once, and of none that was not up', () => {
    const idle = heard(VoiceState.preview({ phase: { kind: 'idle' } }));
    assert.equal(idle.ends(), 0);

    const voice = VoiceState.preview();
    const { ends, stop } = heard(voice);
    voice.hangUp();
    voice.state.partialNext({ isMuted: true });
    assert.equal(ends(), 1);

    voice.start();
    stop();
    voice.hangUp();
    assert.equal(ends(), 1);
  });

  it('tells of a call hung up while it was being joined, and of one that was lost', () => {
    const cancelled = connecting();
    const { ends } = heard(cancelled);
    cancelled.hangUp();
    assert.equal(ends(), 1);

    const lost = VoiceState.preview();
    const dropped = heard(lost);
    lost.state.partialNext(failed);
    assert.equal(dropped.ends(), 1);
  });

  it('tells nothing of a call that could not be joined, until one started again is over', () => {
    const voice = connecting();
    const { ends } = heard(voice);
    voice.state.partialNext(failed);
    assert.equal(ends(), 0);

    voice.state.partialNext({ isActive: true, phase: { kind: 'connecting' } });
    voice.state.partialNext(failed);
    assert.equal(ends(), 0);

    voice.state.partialNext({ ...joined, phase: { kind: 'ready' } });
    voice.state.partialNext(failed);
    assert.equal(ends(), 1);
  });
});

describe("a call's time", () => {
  it('is in minutes, and in hours from one', () => {
    assert.equal(callTimeOf(-5), '00:00');
    assert.equal(callTimeOf(0), '00:00');
    assert.equal(callTimeOf(272_900), '04:32');
    assert.equal(callTimeOf(3_599_999), '59:59');
    assert.equal(callTimeOf(3_872_000), '01:04:32');
  });

  it('counts from when the call was joined, and shows none before', async () => {
    const view = hooked(
      ({ joinedAt }: { joinedAt: number | undefined }) => useCallTime(joinedAt),
      { joinedAt: undefined as number | undefined },
    );
    assert.equal(view.current, '00:00');
    view.rerender({ joinedAt: Date.now() - 41_800 });
    assert.equal(view.current, '00:41');
    await view.settle((time) => time === '00:42');
    await view.unmount();
  });
});
