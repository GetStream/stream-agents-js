/*
 * A page for the playback tests, on happy-dom, as stream-video-js runs them
 * (`@vitest-environment happy-dom`). Importing this puts the page's globals on `globalThis`;
 * `setUserAgent` stands in for stream-video-js's mocks of `isIOS`, `isWebKit` and friends, which
 * read the user agent here.
 */
import { Window } from 'happy-dom';

const page = new Window({ url: 'https://localhost/' });

/** A track, as stream-video-js's `webrtc.mocks` makes one: happy-dom has none that works. */
export class FakeMediaStreamTrack extends EventTarget {
  readyState: MediaStreamTrackState = 'live';
  enabled = true;
  constructor(
    readonly kind: 'audio' | 'video' = 'audio',
    readonly id: string = crypto.randomUUID(),
  ) {
    super();
  }
  stop(): void {
    this.readyState = 'ended';
  }
}

/** A stream, as stream-video-js's `webrtc.mocks` makes one: happy-dom's has no tracks. */
export class FakeMediaStream {
  readonly id = crypto.randomUUID();
  private readonly tracks: FakeMediaStreamTrack[];
  constructor(tracks: FakeMediaStreamTrack[] = []) {
    this.tracks = [...tracks];
  }
  getTracks(): FakeMediaStreamTrack[] {
    return [...this.tracks];
  }
  getAudioTracks(): FakeMediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === 'audio');
  }
  getVideoTracks(): FakeMediaStreamTrack[] {
    return this.tracks.filter((track) => track.kind === 'video');
  }
  addTrack(track: FakeMediaStreamTrack): void {
    this.tracks.push(track);
  }
  removeTrack(track: FakeMediaStreamTrack): void {
    this.tracks.splice(this.tracks.indexOf(track), 1);
  }
}

const globals = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'HTMLMediaElement',
  'HTMLAudioElement',
  'HTMLVideoElement',
  'Event',
  'CustomEvent',
  'EventTarget',
] as const;

for (const name of globals) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value: name === 'window' ? page : page[name as keyof Window],
  });
}

/** User agents the tests pick a browser with. */
export const USER_AGENTS = {
  /** happy-dom's own, which the tests start with: WebKit, not iOS, as in stream-video-js's. */
  happyDom: page.navigator.userAgent,
  iosSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
  chrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  /** A macOS app's WKWebView: WebKit, with no `Safari` token. */
  macWebView:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)',
  firefox:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
} as const;

/** Makes the page's browser the one `ua` names, until the next call. */
export function setUserAgent(ua: string): void {
  Object.defineProperty(page.navigator, 'userAgent', {
    configurable: true,
    get: () => ua,
  });
}

Object.defineProperty(globalThis, 'MediaStream', {
  configurable: true,
  writable: true,
  value: FakeMediaStream,
});
Object.defineProperty(globalThis, 'MediaStreamTrack', {
  configurable: true,
  writable: true,
  value: FakeMediaStreamTrack,
});
