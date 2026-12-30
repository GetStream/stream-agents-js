import { act, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useVoicePermission, type VoicePermission } from '../src/voice.js';
import { forgetMicrophone } from '../src/voice/microphone.js';
import { buttonsNamed, click, keyDown, render, waitFor } from './render.js';

const stop = vi.fn();
const stream = () => ({ getTracks: () => [{ stop }, { stop }] });
const refused = (name: string) => () =>
  Promise.reject(new DOMException('No', name));

const query = vi.fn<() => Promise<{ state: string }>>();
const getUserMedia = vi.fn<() => Promise<unknown>>();

const stub = (mediaDevices: unknown = { getUserMedia }) => {
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices,
    permissions: { query },
  });
};

const show = () => {
  let voice!: VoicePermission;
  const App = () => {
    voice = useVoicePermission({ title: 'Juno' });
    return voice.dialog;
  };
  const { container, unmount } = render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  const dialogOf = () => container.querySelector('dialog');
  /** Asks, and gives what it said once it did. */
  const ensure = () => {
    const answers: boolean[] = [];
    act(() => void voice.ensure().then((answer) => answers.push(answer)));
    return answers;
  };
  const press = (name: string) => click(buttonsNamed(container, name)[0]!);
  const opened = () => waitFor(() => expect(dialogOf()).not.toBeNull());
  return { dialogOf, ensure, opened, press, unmount };
};

const said = (answers: boolean[], answer: boolean) =>
  waitFor(() => expect(answers).toEqual([answer]));

describe('useVoicePermission', () => {
  beforeEach(() => {
    query.mockReset().mockResolvedValue({ state: 'prompt' });
    getUserMedia.mockReset().mockResolvedValue(stream());
    stop.mockReset();
    stub();
  });
  afterEach(() => {
    forgetMicrophone();
    vi.unstubAllGlobals();
  });

  it.each(['granted', 'denied'])(
    'goes on without asking when the microphone is %s',
    async (state) => {
      query.mockResolvedValue({ state });
      const { dialogOf, ensure } = show();
      await said(ensure(), true);
      expect(dialogOf()).toBeNull();
      expect(getUserMedia).not.toHaveBeenCalled();
    },
  );

  it('goes on where the browser cannot say, and where it has no microphone', async () => {
    query.mockRejectedValue(new TypeError('microphone'));
    const { dialogOf, ensure } = show();
    await said(ensure(), true);
    query.mockResolvedValue({ state: 'prompt' });
    stub(undefined);
    stub(null);
    await said(ensure(), true);
    expect(dialogOf()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('says what the microphone is for, asks on Continue, and only once', async () => {
    const { dialogOf, ensure, opened, press } = show();
    const answers = ensure();
    await opened();
    const dialog = dialogOf()!;
    expect(dialog.getAttribute('role')).toBe('alertdialog');
    const textOf = (attribute: string) =>
      document.getElementById(dialog.getAttribute(attribute)!)?.textContent;
    expect(textOf('aria-labelledby')).toBe('Talk to Juno');
    expect(textOf('aria-describedby')).toContain('Allow microphone access');
    expect(document.activeElement?.textContent).toBe('Continue');

    // Another call to it meanwhile doesn't go on, and leaves this one waiting.
    await said(ensure(), false);
    expect(answers).toEqual([]);

    press('Continue');
    await said(answers, true);
    expect(dialogOf()).toBeNull();
    expect(stop).toHaveBeenCalledTimes(2);

    // Some browsers go on saying `prompt` for what was allowed on this page.
    await said(ensure(), true);
    expect(dialogOf()).toBeNull();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['NotAllowedError', false],
    // The call then says what is wrong with the microphone.
    ['NotFoundError', true],
  ])('says after %s whether to go on: %s', async (name, answer) => {
    getUserMedia.mockImplementation(refused(name));
    const { dialogOf, ensure, opened, press } = show();
    const answers = ensure();
    await opened();
    press('Continue');
    await said(answers, answer);
    expect(dialogOf()).toBeNull();
  });

  it('does not go on after Not now or Escape, and asks again the next time', async () => {
    const { dialogOf, ensure, opened, press } = show();
    const first = ensure();
    await opened();
    press('Not now');
    await said(first, false);
    expect(dialogOf()).toBeNull();

    const second = ensure();
    await opened();
    keyDown(dialogOf()!, { key: 'Escape' });
    await said(second, false);
    expect(dialogOf()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('leaves the next question alone when the browser answers one given up on', async () => {
    let allow!: (value: unknown) => void;
    getUserMedia.mockReturnValue(new Promise((resolve) => (allow = resolve)));
    const { dialogOf, ensure, opened, press } = show();
    const first = ensure();
    await opened();
    press('Continue');
    press('Not now');
    await said(first, false);
    // Not allowed yet, as far as the page knows.
    const second = ensure();
    await opened();
    await act(async () => allow(stream()));
    expect(stop).toHaveBeenCalledTimes(2);
    expect(second).toEqual([]);
    expect(dialogOf()).not.toBeNull();
  });

  it('does not go on once what asked is gone', async () => {
    const { ensure, opened, unmount } = show();
    const answers = ensure();
    await opened();
    unmount();
    await said(answers, false);

    // Also before the browser said whether it is decided.
    let decide!: (value: { state: string }) => void;
    query.mockReturnValue(new Promise((resolve) => (decide = resolve)));
    const next = show();
    const early = next.ensure();
    next.unmount();
    decide({ state: 'prompt' });
    await said(early, false);
  });
});
