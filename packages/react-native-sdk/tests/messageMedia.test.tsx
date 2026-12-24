import {
  type MessageAttachment,
  previewMessage,
} from '@stream-io/stream-agents/chat';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Platform, Share, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { MediaViewer } from '../src/message/MediaViewer';
import { MessageMediaView } from '../src/message/MessageMediaView';
import { UserMessageItem } from '../src/message/UserMessageItem';
import { fileNameOf } from '../src/message/media/photoActions';
import { jpegSizeOf } from '../src/message/media/photoSize';
import {
  CARD_WIDTH,
  layoutOf,
  photoAt,
  placeOf,
} from '../src/message/media/stackLayout';
import { ComponentFactoryProvider } from '../src/session/component-factory/context';
import {
  type AttachmentParams,
  type MessageMediaParams,
} from '../src/session/component-factory/types';

const mockCopies: string[][] = [];
const mockShared: string[] = [];
jest.mock('../src/native-specs/NativeStreamAgentsPhotos', () => ({
  __esModule: true,
  default: {
    copyPhoto: (uri: string, name: string) => {
      mockCopies.push([uri, name]);
      return Promise.resolve(`file:///copies/${name}`);
    },
    sharePhoto: (uri: string) => {
      mockShared.push(uri);
      return Promise.resolve();
    },
  },
}));

const mockSaved: string[] = [];
let mockGranted = true;
jest.mock(
  'expo-media-library',
  () => ({
    Asset: {
      create: (uri: string) => {
        mockSaved.push(uri);
        return Promise.resolve({});
      },
    },
    requestPermissionsAsync: () => Promise.resolve({ granted: mockGranted }),
  }),
  { virtual: true },
);

const photo = (
  name: string,
  fields: Partial<MessageAttachment> = {},
): MessageAttachment => ({
  extraData: {},
  kind: 'image',
  mimeType: undefined,
  name,
  size: undefined,
  url: `https://cdn.example.com/${name}`,
  ...fields,
});
const photos = (count: number) =>
  Array.from({ length: count }, (_, at) => photo(`${at + 1}.jpg`));

const { OS } = Platform;
const { share } = Share;
beforeEach(() => {
  jest.useFakeTimers();
  mockCopies.length = 0;
  mockSaved.length = 0;
  mockShared.length = 0;
  mockGranted = true;
});
afterEach(() => {
  Platform.OS = OS;
  Share.share = share;
  jest.useRealTimers();
});

type PanHandlers = Record<
  'onBegin' | 'onEnd' | 'onFinalize' | 'onStart' | 'onUpdate',
  ((event: object, success?: boolean) => void) | undefined
>;
const pan = (
  id: string,
  {
    velocityX = 0,
    x = 0,
    y = 0,
  }: { velocityX?: number; x?: number; y?: number },
) =>
  act(() => {
    const { handlers } = getByGestureTestId(id) as unknown as {
      handlers: PanHandlers & {
        onChange?: (event: object) => void;
      };
    };
    // As on Android, where a drag has not moved yet when it starts.
    const start = { translationX: 0, translationY: 0 };
    const moved = { translationX: Math.sign(x), translationY: Math.sign(y) };
    const end = { translationX: x, translationY: y, velocityX, velocityY: 0 };
    handlers.onBegin?.(start);
    handlers.onStart?.(start);
    handlers.onUpdate?.(moved);
    handlers.onChange?.({
      ...moved,
      changeX: moved.translationX,
      changeY: moved.translationY,
    });
    handlers.onUpdate?.(end);
    handlers.onChange?.({
      ...end,
      changeX: x - moved.translationX,
      changeY: y - moved.translationY,
    });
    handlers.onEnd?.(end, true);
    handlers.onFinalize?.(end, true);
    jest.advanceTimersByTime(2000);
  });
const swipeStack = (x: number, velocityX = 0) =>
  pan('ai-photo-stack-swipe', { velocityX, x });

// Animated styles stay at their first frame here, and the viewer's first is transparent.
const HIDDEN = { includeHiddenElements: true };
const button = (name: string) => screen.getByLabelText(name, HIDDEN);
const shownText = (text: string) => screen.getByText(text, HIDDEN);
const viewed = () => screen.getByTestId('ai-media-viewer-photo', HIDDEN);

const renderMedia = (media: ReactElement) =>
  render(<GestureHandlerRootView>{media}</GestureHandlerRootView>);

const front = () => screen.getByTestId('ai-photo-stack-front');
const load = (width: number, height: number) =>
  fireEvent(
    screen.UNSAFE_getAllByProps({ resizeMode: 'cover' })[0] as never,
    'load',
    { nativeEvent: { source: { height, width } } },
  );
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
  });

describe('UserMessageItem with photos', () => {
  const Media = ({ attachments }: MessageMediaParams) => (
    <Text>{`media:${attachments.map(({ name }) => name).join()}`}</Text>
  );
  const Attachment = ({ attachment }: AttachmentParams) => (
    <Text>{`file:${attachment.name}`}</Text>
  );

  it('gives its photos to the MessageMedia slot together, and the rest to Attachment one by one', () => {
    render(
      <ComponentFactoryProvider
        componentFactory={{ Attachment, MessageMedia: Media }}
      >
        <UserMessageItem
          attachments={[
            photo('a.jpg'),
            photo('b.pdf', { kind: 'file' }),
            photo('c.jpg'),
            photo('gone.jpg', { url: undefined }),
          ]}
          message={previewMessage({ id: 'q', role: 'user', text: 'Look' })}
          text="Look"
        />
      </ComponentFactoryProvider>,
    );

    expect(screen.getByText('media:a.jpg,c.jpg')).toBeTruthy();
    expect(screen.getByText('file:b.pdf')).toBeTruthy();
    expect(screen.getByText('file:gone.jpg')).toBeTruthy();
  });

  it('shows only the photo for a message without text', () => {
    render(
      <UserMessageItem
        attachments={[photo('a.jpg')]}
        message={previewMessage({ id: 'q', role: 'user', text: '' })}
        text=""
      />,
    );

    expect(screen.getByTestId('ai-message-photo')).toBeTruthy();
    expect(screen.queryByText('a.jpg')).toBeNull();
  });
});

describe('MessageMediaView', () => {
  it('sizes one photo by its own shape once it has loaded, and opens it', () => {
    render(
      <MessageMediaView role="user" attachments={[photo('portrait.jpg')]} />,
    );
    load(960, 1280);

    const pressable = screen.getByTestId('ai-message-photo');
    const box = screen.UNSAFE_getAllByType(View).find((view) => {
      const style = StyleSheet.flatten(view.props.style);
      return style?.boxShadow;
    });
    expect(StyleSheet.flatten(box?.props.style)).toMatchObject({
      height: 320,
      width: 240,
    });

    fireEvent.press(pressable);
    expect(viewed().props.source).toEqual({
      uri: 'https://cdn.example.com/portrait.jpg',
    });
  });

  it('counts every photo, and moves one at a time without going round', () => {
    renderMedia(<MessageMediaView role="user" attachments={photos(4)} />);
    expect(shownText('4 images')).toBeTruthy();

    swipeStack(-CARD_WIDTH);
    expect(shownText('2 of 4')).toBeTruthy();
    swipeStack(-20, -1500);
    expect(shownText('3 of 4')).toBeTruthy();
    swipeStack(-3 * CARD_WIDTH, -5000);
    expect(shownText('4 of 4')).toBeTruthy();
    swipeStack(-CARD_WIDTH, -1500);
    expect(shownText('4 of 4')).toBeTruthy();
    swipeStack(CARD_WIDTH);
    expect(shownText('3 of 4')).toBeTruthy();
  });

  it('goes back to the photo in front after a short drag, and past the first', () => {
    renderMedia(<MessageMediaView role="user" attachments={photos(3)} />);

    swipeStack(-CARD_WIDTH / 4);
    expect(front().props.accessibilityLabel).toBe('Image 1 of 3');
    swipeStack(CARD_WIDTH, 1500);
    expect(front().props.accessibilityLabel).toBe('Image 1 of 3');
  });

  it('opens the photo in front', () => {
    renderMedia(<MessageMediaView role="user" attachments={photos(3)} />);
    swipeStack(-CARD_WIDTH);

    fireEvent.press(front());
    expect(viewed().props.source).toEqual({
      uri: 'https://cdn.example.com/2.jpg',
    });
    expect(screen.getAllByText('2 of 3', HIDDEN)).toHaveLength(2);
  });

  it('moves with VoiceOver as an adjustable element', () => {
    renderMedia(<MessageMediaView role="user" attachments={photos(3)} />);
    expect(front().props.accessibilityRole).toBe('adjustable');
    const act_ = (actionName: string) =>
      fireEvent(front(), 'accessibilityAction', {
        nativeEvent: { actionName },
      });

    act_('increment');
    expect(front().props.accessibilityLabel).toBe('Image 2 of 3');
    act_('decrement');
    act_('decrement');
    expect(front().props.accessibilityLabel).toBe('Image 1 of 3');
  });

  it('names its moves for TalkBack, only those there are', () => {
    Platform.OS = 'android';
    renderMedia(<MessageMediaView role="user" attachments={photos(2)} />);
    const labels = () =>
      (front().props.accessibilityActions as { label: string }[]).map(
        ({ label }) => label,
      );
    expect(labels()).toEqual(['Next image']);

    fireEvent(front(), 'accessibilityAction', {
      nativeEvent: { actionName: 'next' },
    });
    expect(labels()).toEqual(['Previous image']);
    expect(front().props.accessibilityLabel).toBe('Image 2 of 2');
  });
});

describe('MediaViewer', () => {
  const open = (onClose = jest.fn()) => {
    render(<MediaViewer items={photos(3)} onClose={onClose} startIndex={1} />);
    act(() => void jest.advanceTimersByTime(500));
    return onClose;
  };

  it('moves between the photos with a swipe, and stops at the last', () => {
    open();
    expect(shownText('2.jpg')).toBeTruthy();
    expect(shownText('2 of 3')).toBeTruthy();

    pan('ai-media-viewer-pan', { x: -600 });
    expect(shownText('3 of 3')).toBeTruthy();
    pan('ai-media-viewer-pan', { x: -600 });
    expect(shownText('3 of 3')).toBeTruthy();
  });

  it('closes with a long drag down, and not with a short one', () => {
    const onClose = open();

    pan('ai-media-viewer-pan', { y: 60 });
    expect(onClose).not.toHaveBeenCalled();
    pan('ai-media-viewer-pan', { y: 200 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes with its button', () => {
    const onClose = open();

    fireEvent.press(button('Close'));
    act(() => void jest.advanceTimersByTime(500));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saves a copy of the photo shown to the library', async () => {
    open();

    fireEvent.press(button('Download'));
    await settle();
    expect(mockCopies).toEqual([['https://cdn.example.com/2.jpg', '2.jpg']]);
    expect(mockSaved).toEqual(['file:///copies/2.jpg']);
  });

  it('saves nothing when the person says no', async () => {
    mockGranted = false;
    const { warn } = console;
    console.warn = () => undefined;
    open();

    fireEvent.press(button('Download'));
    await settle();
    console.warn = warn;
    expect(mockSaved).toEqual([]);
  });

  it('shares a copy through the system: its own share sheet on iOS, ours on Android', async () => {
    const shared: unknown[] = [];
    Share.share = (content) => {
      shared.push(content);
      return Promise.resolve({
        action: Share.sharedAction,
        activityType: undefined,
      });
    };
    open();

    fireEvent.press(button('Share'));
    await settle();
    expect(shared).toEqual([{ url: 'file:///copies/2.jpg' }]);

    Platform.OS = 'android';
    fireEvent.press(button('Share'));
    await settle();
    expect(shared).toHaveLength(1);
    expect(mockShared).toEqual(['file:///copies/2.jpg']);
  });
});

describe('a stack', () => {
  it('fills the places behind the last photo with the ones just swiped away', () => {
    const behind = (index: number, count: number) =>
      [0, 1, 2]
        .slice(0, Math.min(count, 3))
        .map((at) => photoAt(index + at, count));

    expect(behind(0, 4)).toEqual([0, 1, 2]);
    expect(behind(2, 4)).toEqual([2, 3, 1]);
    expect(behind(3, 4)).toEqual([3, 1, 2]);
    expect(behind(1, 2)).toEqual([1, 0]);
  });

  it('only fades its cards with reduced motion', () => {
    const { slots } = layoutOf(3);

    expect(placeOf(-0.5, slots, false)).toMatchObject({
      opacity: 1,
      x: -CARD_WIDTH / 2,
    });
    expect(placeOf(-0.5, slots, true)).toEqual({
      opacity: 0.5,
      turn: 0,
      x: 0,
      y: 0,
    });
  });
});

describe('jpegSizeOf', () => {
  const uri = (...bytes: number[]) =>
    `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;

  it('reads the size from the frame header, past the segments before it', () => {
    const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
    const frame = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x05, 0x00, 0x03, 0xc0, 0x03];

    expect(jpegSizeOf(uri(0xff, 0xd8, ...app0, ...frame))).toEqual({
      height: 1280,
      width: 960,
    });
  });

  it('knows nothing of a cut off photo, or of one that is not a JPEG', () => {
    expect(jpegSizeOf(uri(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04))).toBeUndefined();
    expect(jpegSizeOf('data:image/png;base64,iVBORw0KGgo=')).toBeUndefined();
    expect(jpegSizeOf('https://cdn.example.com/a.jpg')).toBeUndefined();
  });
});

describe('fileNameOf', () => {
  it('keeps a name with an extension, and gives one to a name without', () => {
    expect(fileNameOf(photo('cat.PNG'), 'cat.PNG')).toBe('cat.PNG');
    expect(
      fileNameOf(photo('x', { url: 'data:image/png;base64,AA' }), 'Image'),
    ).toBe('Image.png');
    expect(fileNameOf(photo('x', { mimeType: 'image/jpeg' }), 'Image')).toBe(
      'Image.jpg',
    );
    expect(
      fileNameOf(photo('x', { url: 'https://x.io/a.webp?w=1' }), 'a/b'),
    ).toBe('a-b.webp');
  });
});
