import type { MessageAttachment } from '@stream-io/stream-agents/chat';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import {
  AccessibilityInfo,
  StyleSheet,
  View,
  type ViewProps,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { MediaViewer } from '../src/message/MediaViewer';
import { MessageMediaView } from '../src/message/MessageMediaView';
import { fileNameOf } from '../src/message/media/photoActions';

type Listener = (payload?: object) => void;

const mockPlayers: {
  currentTime: number;
  emit: (event: string, payload?: object) => void;
  pause: jest.Mock;
  play: jest.Mock;
  url: string;
}[] = [];

jest.mock(
  'expo-video',
  () => {
    const { useState: mockUseState } =
      jest.requireActual<typeof import('react')>('react');
    const { View: MockView } =
      jest.requireActual<typeof import('react-native')>('react-native');
    return {
      useVideoPlayer: (url: string, setup?: (player: object) => void) => {
        const [player] = mockUseState(() => {
          const listeners = new Map<string, Listener>();
          const made = {
            addListener: (event: string, listener: Listener) => {
              listeners.set(event, listener);
              return { remove: () => listeners.delete(event) };
            },
            currentTime: 0,
            duration: 0,
            emit: (event: string, payload?: object) =>
              listeners.get(event)?.(payload),
            generateThumbnailsAsync: () =>
              Promise.resolve([{ height: 512, width: 288 }]),
            pause: jest.fn(),
            play: jest.fn(),
            status: 'loading',
            url,
            videoTrack: null,
          };
          setup?.(made);
          mockPlayers.push(made);
          return made;
        });
        return player;
      },
      VideoView: (props: object) => <MockView {...props} />,
    };
  },
  { virtual: true },
);

const video = (fields: Partial<MessageAttachment> = {}): MessageAttachment => ({
  extraData: {},
  kind: 'video',
  mimeType: undefined,
  name: 'clip.mp4',
  size: undefined,
  url: 'https://cdn.example.com/clip.mp4',
  ...fields,
});
const photo = (name: string) =>
  video({ kind: 'image', name, url: `https://cdn.example.com/${name}` });
const withThumbnail = {
  duration: 15,
  height: 960,
  thumbnailUrl: 'https://cdn.example.com/clip.jpg',
  width: 540,
};

const openViewer = (items: MessageAttachment[]) => {
  render(<MediaViewer items={items} onClose={() => undefined} />);
  return act(() => Promise.resolve());
};
const last = () => mockPlayers[mockPlayers.length - 1]!;
const emit = async (event: string, payload?: object, player = last()) => {
  await act(async () => {
    player.emit(event, payload);
    await Promise.resolve();
  });
};
const showFrame = () =>
  fireEvent(
    screen.getByTestId('ai-message-video-player', HIDDEN),
    'firstFrameRender',
  );
// What a video shows is said by its button.
const HIDDEN = { includeHiddenElements: true };
const thumbnail = () =>
  screen.UNSAFE_getAllByProps({ resizeMode: 'cover' })[0] as never;
const loadThumbnail = () =>
  fireEvent(thumbnail(), 'load', {
    nativeEvent: { source: { height: 960, width: 540 } },
  });
const tap = (id = 'ai-message-video') =>
  fireEvent.press(screen.getByTestId(id, HIDDEN));

let reduceMotion = false;
beforeEach(() => {
  mockPlayers.length = 0;
  reduceMotion = false;
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockImplementation(() => Promise.resolve(reduceMotion));
});
afterEach(() => jest.restoreAllMocks());

describe('a video alone', () => {
  it('waits on its thumbnail without a player, at its own shape', async () => {
    render(
      <MessageMediaView role="user" attachments={[video(withThumbnail)]} />,
    );
    expect(screen.getByTestId('ai-video-loading', HIDDEN)).toBeTruthy();
    loadThumbnail();
    expect(mockPlayers).toHaveLength(0);
    expect(screen.queryByTestId('ai-video-loading', HIDDEN)).toBeNull();
    expect(screen.getByTestId('ai-video-play', HIDDEN)).toBeTruthy();
    expect(screen.getByText('0:15', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Video, 0:15')).toBeTruthy();
  });

  it('plays in place, counts up, pauses, and shows its length once over', async () => {
    render(
      <MessageMediaView role="user" attachments={[video(withThumbnail)]} />,
    );
    loadThumbnail();
    tap();
    showFrame();
    expect(last().play).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ai-video-pause', HIDDEN)).toBeTruthy();
    expect(screen.getByText('0:00', HIDDEN)).toBeTruthy();
    await emit('timeUpdate', { currentTime: 4.2 });
    expect(screen.getByText('0:04', HIDDEN)).toBeTruthy();
    last().currentTime = 5.1;
    tap();
    expect(last().pause).toHaveBeenCalled();
    expect(screen.getByText('0:05', HIDDEN)).toBeTruthy();
    tap();
    await emit('playToEnd');
    expect(last().currentTime).toBe(0);
    expect(screen.getByTestId('ai-video-play', HIDDEN)).toBeTruthy();
    expect(screen.getByText('0:15', HIDDEN)).toBeTruthy();
  });

  it('is a plain card without a thumbnail, and loads once it plays', async () => {
    render(<MessageMediaView role="user" attachments={[video()]} />);
    expect(mockPlayers).toHaveLength(0);
    expect(screen.getByTestId('ai-video-blank', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('ai-video-play', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Video')).toBeTruthy();
    tap();
    expect(last().play).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('ai-video-loading', HIDDEN)).toBeTruthy();
    await emit('sourceLoad', {
      availableVideoTracks: [{ size: { height: 1080, width: 1920 } }],
      duration: 6,
    });
    showFrame();
    expect(screen.queryByTestId('ai-video-blank', HIDDEN)).toBeNull();
    await emit('playToEnd');
    expect(screen.getByText('0:06', HIDDEN)).toBeTruthy();
    const boxes = screen
      .UNSAFE_getAllByType(View)
      .map(({ props }) => StyleSheet.flatten((props as ViewProps).style));
    expect(boxes).toContainEqual(
      expect.objectContaining({ height: 320, width: 180 }),
    );
  });

  it('is a plain card when the thumbnail fails', () => {
    render(
      <MessageMediaView role="user" attachments={[video(withThumbnail)]} />,
    );
    fireEvent(thumbnail(), 'error');
    expect(mockPlayers).toHaveLength(0);
    expect(screen.getByTestId('ai-video-blank', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('ai-video-play', HIDDEN)).toBeTruthy();
  });

  it('is tried again when it cannot load', async () => {
    render(<MessageMediaView role="user" attachments={[video()]} />);
    tap();
    await emit('statusChange', { status: 'error' });
    expect(screen.getByTestId('ai-video-failed', HIDDEN)).toBeTruthy();
    const button = screen.getByLabelText('Video failed to load');
    expect(button.props as object).toMatchObject({
      accessibilityHint: 'Double tap to retry',
    });
    tap();
    expect(mockPlayers).toHaveLength(2);
    expect(last().play).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('ai-video-failed', HIDDEN)).toBeNull();
    showFrame();
    expect(screen.getByTestId('ai-video-pause', HIDDEN)).toBeTruthy();
  });

  it('pauses when another one plays', async () => {
    render(
      <>
        <MessageMediaView role="user" attachments={[video()]} />
        <MessageMediaView
          role="user"
          attachments={[video({ url: 'https://cdn.example.com/two.mp4' })]}
        />
      </>,
    );
    const [one, two] = screen.getAllByTestId('ai-message-video', HIDDEN);
    fireEvent.press(one!);
    const first = last();
    first.pause.mockClear();
    fireEvent.press(two!);
    expect(first.pause).toHaveBeenCalledTimes(1);
    expect(last().play).toHaveBeenCalledTimes(1);
  });
});

describe('videos among photos', () => {
  const mixed = [video(withThumbnail), photo('2.jpg'), video({ url: 'x.mp4' })];

  it('counts items, and only the front card says it plays', async () => {
    render(
      <GestureHandlerRootView>
        <MessageMediaView role="user" attachments={mixed} />
      </GestureHandlerRootView>,
    );
    expect(screen.getByText('3 items', HIDDEN)).toBeTruthy();
    expect(screen.getAllByTestId('ai-video-play', HIDDEN)).toHaveLength(1);
    expect(screen.getByText('0:15', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Video, 0:15, 1 of 3')).toBeTruthy();
    expect(screen.getAllByTestId('ai-video-blank', HIDDEN)).toHaveLength(1);
    expect(mockPlayers).toHaveLength(0);
  });

  it('plays as the viewer opens on it', async () => {
    await openViewer(mixed);
    expect(last().play).toHaveBeenCalledTimes(1);
    tap('ai-media-viewer-video');
    expect(last().pause).toHaveBeenCalled();
  });

  it('waits for a tap in the viewer with less motion', async () => {
    reduceMotion = true;
    await openViewer(mixed);
    expect(mockPlayers).toHaveLength(0);
    tap('ai-media-viewer-video');
    expect(last().play).toHaveBeenCalledTimes(1);
  });
});

it('keeps the extension of a video it shares', () => {
  expect(fileNameOf(video({ url: 'https://a.b/c' }), 'Clip')).toBe('Clip.mp4');
  expect(fileNameOf(video({ mimeType: 'video/quicktime' }), 'Clip')).toBe(
    'Clip.mov',
  );
  expect(fileNameOf(video(), 'Clip.webm')).toBe('Clip.webm');
});
