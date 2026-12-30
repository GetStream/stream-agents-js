import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { MessageMediaView } from '../src/message/MessageMediaView';

type VideoProps = {
  onEnd: () => void;
  onError: () => void;
  onLoad: (loaded: { duration: number; naturalSize: object }) => void;
  onProgress: (progress: { currentTime: number }) => void;
  onReadyForDisplay: () => void;
  paused: boolean;
};

const mockShown: VideoProps[] = [];
const mockSeek = jest.fn();
jest.mock(
  'react-native-video',
  () => {
    const { forwardRef, useImperativeHandle } =
      jest.requireActual<typeof import('react')>('react');
    const { View } =
      jest.requireActual<typeof import('react-native')>('react-native');
    return {
      __esModule: true,
      default: forwardRef((props: VideoProps, ref) => {
        useImperativeHandle(ref, () => ({ seek: mockSeek }));
        mockShown.push(props);
        return <View testID="rn-video" />;
      }),
    };
  },
  { virtual: true },
);

const clip: MessageAttachment = {
  extraData: {},
  kind: 'video',
  mimeType: undefined,
  name: 'clip.mp4',
  size: undefined,
  url: 'https://cdn.example.com/clip.mp4',
};
const HIDDEN = { includeHiddenElements: true };
const shown = () => mockShown[mockShown.length - 1]!;

it('plays a video on react-native-video', () => {
  render(<MessageMediaView role="user" attachments={[clip]} />);
  expect(mockShown).toHaveLength(0);
  fireEvent.press(screen.getByTestId('ai-message-video', HIDDEN));
  expect(shown().paused).toBe(false);
  act(() => {
    shown().onLoad({ duration: 6, naturalSize: { height: 720, width: 1280 } });
    shown().onReadyForDisplay();
  });
  act(() => shown().onProgress({ currentTime: 2.4 }));
  expect(screen.getByText('0:02', HIDDEN)).toBeTruthy();
  act(() => shown().onEnd());
  expect(mockSeek).toHaveBeenCalledWith(0);
  expect(shown().paused).toBe(true);
  expect(screen.getByText('0:06', HIDDEN)).toBeTruthy();
  act(() => shown().onError());
  expect(screen.getByTestId('ai-video-failed', HIDDEN)).toBeTruthy();
});
