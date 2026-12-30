import { VoiceState } from '@stream-io/stream-agents/voice';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VoiceCallBar } from '../src/voice.js';
import { byLabel, click, render } from './render.js';

const noop = () => undefined;

const barOf = (container: HTMLElement) =>
  container.querySelector('.str-agents__voice-call-bar');

const openOf = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>(
    '.str-agents__voice-call-bar__open',
  )!;

describe('VoiceCallBar', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A call that was joined 42 s ago. */
  const onCall = (options: { isMuted?: boolean } = {}) =>
    VoiceState.preview({ joinedAt: Date.now() - 42_000, ...options });

  it('shows the call with its time, and opens it', () => {
    const opened: string[] = [];
    const { container } = render(
      <VoiceCallBar
        onOpenCall={() => opened.push('call')}
        voice={onCall({ isMuted: true })}
      />,
    );
    const open = openOf(container);
    expect(open.textContent).toBe('In voice callMuted · 00:42');
    const described = open.getAttribute('aria-describedby');
    expect(document.getElementById(described!)?.textContent).toBe(
      'Opens the call',
    );
    click(open);
    expect(opened).toEqual(['call']);

    act(() => vi.advanceTimersByTime(1000));
    expect(open.textContent).toBe('In voice callMuted · 00:43');
  });

  it('says that the call is being joined, and mutes meanwhile', () => {
    const voice = VoiceState.preview({
      phase: { kind: 'connecting' },
      isCallJoined: false,
    });
    const { container } = render(
      <VoiceCallBar onOpenCall={noop} voice={voice} />,
    );
    expect(openOf(container).textContent).toBe('In voice callConnecting...');
    click(byLabel(container, 'Mute microphone'));
    expect(voice.state.getLatestValue().isMuted).toBe(true);
    expect(byLabel(container, 'Unmute microphone')).toBeTruthy();
  });

  it('goes as the call is over, out of reach and keeping its last time while it does', () => {
    const { container } = render(
      <VoiceCallBar onOpenCall={noop} voice={onCall()} />,
    );
    click(byLabel(container, 'Hang up'));
    const bar = barOf(container)!;
    expect(bar.hasAttribute('inert')).toBe(true);
    expect(bar.textContent).toContain('00:42');

    act(() => vi.advanceTimersByTime(2000));
    expect(barOf(container)).toBeNull();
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
      <VoiceCallBar onOpenCall={noop} voice={voice} />,
    );
    click(byLabel(container, 'Hang up'));
    expect(told).toEqual(['call-1 false', 'hang up']);
  });

  it("stays away while the call's screen is open, and with no call", () => {
    const voice = onCall();
    const bar = (isVisible: boolean) => (
      <VoiceCallBar isVisible={isVisible} onOpenCall={noop} voice={voice} />
    );
    const { container, rerender } = render(bar(false));
    expect(barOf(container)).toBeNull();
    rerender(bar(true));
    expect(barOf(container)!.hasAttribute('inert')).toBe(false);
    rerender(bar(false));
    expect(barOf(container)!.hasAttribute('inert')).toBe(true);
    // Shown again before it was gone, it stays.
    rerender(bar(true));
    act(() => vi.advanceTimersByTime(2000));
    expect(barOf(container)!.hasAttribute('inert')).toBe(false);

    const idle = VoiceState.preview({ phase: { kind: 'idle' } });
    expect(
      barOf(render(<VoiceCallBar onOpenCall={noop} voice={idle} />).container),
    ).toBeNull();
  });
});
