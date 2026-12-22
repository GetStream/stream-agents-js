import type { LegendListRef } from '@legendapp/list/react-native';
import { act, renderHook } from '@testing-library/react-native';
import type { SharedValue } from 'react-native-reanimated';

import { useEndInView } from '../src/session/chat-list/useEndInView';
import type { KeyboardFrame } from '../src/session/chat-list/useKeyboardOverlap';

const nextFrame = () =>
  act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });

const listOf = (last: { position: number; size: number }) => ({
  current: {
    getState: () => ({
      data: [{}, {}, {}],
      positionAtIndex: () => last.position,
      scroll: 0,
      scrollLength: 500,
      sizeAtIndex: () => last.size,
    }),
  } as unknown as LegendListRef,
});

const renderEnd = (last: { position: number; size: number }) =>
  renderHook(() =>
    useEndInView({
      bottomInset: 100,
      headerSize: { current: 0 },
      keyboard: {
        value: { height: 0, progress: 0 },
      } as unknown as SharedValue<KeyboardFrame>,
      keyboardOffset: { current: 0 },
      listRef: listOf(last),
    }),
  );

describe('useEndInView', () => {
  it('counts the last row up to the end of its content, not the room it keeps', async () => {
    const { result } = renderEnd({ position: 380, size: 126 });
    act(() => result.current.scheduleCheckEnd());
    await nextFrame();
    expect(result.current.isEndInView).toBe(false);

    act(() => result.current.setEndContent(0));
    await nextFrame();
    expect(result.current.isEndInView).toBe(true);

    act(() => result.current.setEndContent(126));
    await nextFrame();
    expect(result.current.isEndInView).toBe(false);
  });
});
