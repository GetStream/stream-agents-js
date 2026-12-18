import { useDictationFlow } from '@stream-io/stream-agents/react';
import { act, renderHook } from '@testing-library/react-native';
import { PermissionsAndroid, Platform } from 'react-native';

import { MessageComposerState } from '../src/composer/MessageComposerState';
import { useComposerDictation } from '../src/composer/useComposerDictation';
import { dictationStore, dictationStoreApi } from '../src/dictation/store';
import { useDictation } from '../src/dictation/useDictation';
import * as dictation from '../src/native/dictation';

const { nativeDictation } = dictation;
const prompt = () => {
  let grant = () => {};
  const answer = new Promise<typeof PermissionsAndroid.RESULTS.GRANTED>(
    (resolve) => {
      grant = () => resolve(PermissionsAndroid.RESULTS.GRANTED);
    },
  );
  jest.spyOn(PermissionsAndroid, 'request').mockReturnValueOnce(answer);
  return () => act(async () => grant());
};

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(dictation, 'isDictationAvailable').mockReturnValue(true);
  jest.spyOn(nativeDictation, 'start').mockImplementation(() => {});
  jest.spyOn(nativeDictation, 'cancel').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  dictationStoreApi.reset();
});

it.each(['unmount', 'disable', 'replace'])(
  'abandons a pending composer start on %s',
  async (change) => {
    const grant = prompt();
    const composer = new MessageComposerState();
    const { result, rerender, unmount } = renderHook(
      ({
        draft,
        enabled,
      }: {
        draft: MessageComposerState;
        enabled: boolean;
      }) => {
        const { flow } = useDictationFlow(draft, jest.fn());
        return useComposerDictation(flow, { enabled });
      },
      { initialProps: { draft: composer, enabled: true } },
    );
    act(() => result.current?.start());
    expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
    if (change === 'unmount') {
      unmount();
    } else if (change === 'disable') {
      rerender({ draft: composer, enabled: false });
    } else {
      rerender({ draft: new MessageComposerState(), enabled: true });
    }
    await grant();
    expect(nativeDictation.start).not.toHaveBeenCalled();
    expect(dictationStore.getLatestValue().state).toBe('idle');
  },
);

it('shares one set of listeners and lets only the latest pending owner start', async () => {
  const first = prompt();
  const second = prompt();
  const remove = jest.fn();
  jest.spyOn(nativeDictation, 'addResultListener').mockReturnValue(remove);
  const a = renderHook(() => useDictation(undefined, { source: 'a' }));
  const b = renderHook(() => useDictation(undefined, { source: 'b' }));
  expect(nativeDictation.addResultListener).toHaveBeenCalledTimes(1);
  void a.result.current.start();
  void b.result.current.start();
  await second();
  await first();
  expect(nativeDictation.start).toHaveBeenCalledTimes(1);
  expect(dictationStore.getLatestValue().source).toBe('b');
  a.unmount();
  expect(nativeDictation.cancel).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  // Even before a native "starting" event, the owner has to stop capture on unmount.
  b.unmount();
  expect(nativeDictation.cancel).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
});

it.each(['stop', 'cancel'] as const)(
  'invalidates a pending prompt on %s',
  async (action) => {
    const grant = prompt();
    const { result } = renderHook(() => useDictation());
    void result.current.start();
    result.current[action]();
    await grant();
    expect(nativeDictation.start).not.toHaveBeenCalled();
  },
);

it('records permission request failures and permits another start', async () => {
  jest
    .spyOn(PermissionsAndroid, 'request')
    .mockRejectedValueOnce(new Error('no activity'))
    .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
  const { result } = renderHook(() => useDictation());
  await act(() => result.current.start());
  expect(dictationStore.getLatestValue().error?.code).toBe('NO_PERMISSION');
  expect(nativeDictation.start).not.toHaveBeenCalled();
  await act(() => result.current.start());
  expect(dictationStore.getLatestValue().error).toBeNull();
  expect(nativeDictation.start).toHaveBeenCalledTimes(1);
});

it('releases the owner when starting the native recognizer throws', async () => {
  jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  jest.spyOn(nativeDictation, 'start').mockImplementationOnce(() => {
    throw new Error('busy');
  });
  const { result } = renderHook(() => useDictation());
  await act(() => result.current.start());
  expect(dictationStore.getLatestValue().error?.code).toBe('INTERNAL_ERROR');
  await act(() => result.current.start());
  expect(nativeDictation.start).toHaveBeenCalledTimes(2);
});
