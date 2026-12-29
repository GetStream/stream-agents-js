import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  type BrowserCameraEnvironment,
  createBrowserCamera,
  SPARE_FRAMES,
} from '../../src/camera/browser-camera.js';
import { cameraError } from '../../src/camera/camera-error.js';
import { CallFailedError, CameraFrames } from '../../src/index.js';
import { useFakeClock } from '../clock.js';

/** A camera track: stops, and ends when the test says. */
class FakeTrack extends EventTarget {
  stopped = false;
  /** Whether the browser holds its pictures back, as iOS does for a page behind another. */
  muted = false;
  constructor(readonly facingMode: string | undefined) {
    super();
  }
  stop(): void {
    this.stopped = true;
  }
  getSettings(): { facingMode?: string } {
    return this.facingMode === undefined ? {} : { facingMode: this.facingMode };
  }
  ended(): void {
    this.dispatchEvent(new Event('ended'));
  }
}

class FakeStream {
  constructor(readonly track: FakeTrack) {}
  getTracks(): FakeTrack[] {
    return [this.track];
  }
  getVideoTracks(): FakeTrack[] {
    return [this.track];
  }
}

/** The page: a document that hides, a window that leaves, and a camera that answers as told. */
class FakePage {
  readonly asked: MediaStreamConstraints[] = [];
  readonly streams: FakeStream[] = [];
  readonly document = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
    createElement: () => this.video,
  });
  readonly window = new EventTarget();
  readonly video = {
    muted: false,
    playsInline: false,
    srcObject: null as unknown,
    videoWidth: 1920,
    videoHeight: 1080,
    play: async () => undefined,
    pause: () => undefined,
  };
  /** The canvases frames were drawn on, by size. */
  readonly drawn: [number, number][] = [];
  /** What `getUserMedia` rejects with next. */
  refuse: unknown;
  /** Holds `getUserMedia` until the test lets it go. */
  held: Promise<void> | undefined;
  facingMode: string | undefined = 'environment';
  hasMediaDevices = true;

  readonly environment: BrowserCameraEnvironment = {
    mediaDevices: () =>
      this.hasMediaDevices
        ? {
            getUserMedia: async (constraints?: MediaStreamConstraints) => {
              this.asked.push(constraints ?? {});
              await this.held;
              if (this.refuse !== undefined) {
                throw this.refuse;
              }
              const stream = new FakeStream(new FakeTrack(this.facingMode));
              this.streams.push(stream);
              return stream as unknown as MediaStream;
            },
          }
        : undefined,
    document: () => this.document as unknown as Document,
    window: () => this.window as unknown as Window,
    canvas: (width, height) => ({
      getContext: () => ({
        drawImage: () => {
          this.drawn.push([width, height]);
        },
      }),
      convertToBlob: async () =>
        new Blob([`jpeg ${this.drawn.length}`], { type: 'image/jpeg' }),
    }),
  };

  hide(): void {
    this.document.visibilityState = 'hidden';
    this.document.dispatchEvent(new Event('visibilitychange'));
  }
}

const domError = (name: string) => Object.assign(new Error(name), { name });

const decoded = (base64: string) => Buffer.from(base64, 'base64').toString();

describe('browserCamera', () => {
  it('asks for the back lens at 1280×720, without audio', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    await camera.start(
      () => undefined,
      () => undefined,
    );

    assert.deepEqual(page.asked, [
      {
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      },
    ]);
    assert.equal(page.video.muted, true);
    assert.equal(page.video.playsInline, true);
    camera.stop();
  });

  it('keeps a frame every half second, at most 1024 pixels long, loaded as base64 JPEG', async (t) => {
    const clock = useFakeClock(t);
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const frames: { id: number; capturedAt: number }[] = [];
    await camera.start(
      (frame) => frames.push(frame),
      () => undefined,
    );

    clock.tick(CameraFrames.every);
    await clock.advance(0);
    clock.tick(CameraFrames.every);
    await clock.advance(0);

    assert.equal(frames.length, 2);
    assert.deepEqual(page.drawn[0], [1024, 576]);
    assert.equal(decoded(await camera.jpeg(frames[1]!.id)), 'jpeg 2');
    camera.stop();
  });

  it('keeps the newest frames and a few spare, and rejects one no longer kept', async (t) => {
    const clock = useFakeClock(t);
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const ids: number[] = [];
    await camera.start(
      ({ id }) => ids.push(id),
      () => undefined,
    );
    const kept = CameraFrames.keep + SPARE_FRAMES;
    for (let each = 0; each < kept + 2; each++) {
      clock.tick(CameraFrames.every);
      await clock.advance(0);
    }

    await assert.rejects(camera.jpeg(ids[0]!), /no longer kept/);
    await assert.rejects(camera.jpeg(ids[1]!), /no longer kept/);
    assert.ok(await camera.jpeg(ids[2]!));
    assert.ok(await camera.jpeg(ids.at(-1)!));
    camera.stop();
    await assert.rejects(camera.jpeg(ids.at(-1)!), /no longer kept/);
  });

  it('says why the browser refused the camera, by the same codes as React Native', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const cases: [string, RegExp][] = [
      ['NotAllowedError', /was not allowed/],
      ['NotFoundError', /no camera/],
      ['OverconstrainedError', /no camera/],
      ['NotReadableError', /another app has the camera/],
      ['AbortError', /another app has the camera/],
      ['SecurityError', /HTTPS/],
    ];
    for (const [name, message] of cases) {
      page.refuse = domError(name);
      const failure = await camera
        .start(
          () => undefined,
          () => undefined,
        )
        .then(
          () => undefined,
          (error: unknown) => error,
        );
      assert.ok(failure instanceof CallFailedError, name);
      assert.match(failure.message, message, name);
    }
  });

  it("says a camera turned off by a policy without the browser's HTTPS reason, for React Native", () => {
    // React Native hands its native codes to the same cameraError: an Android camera turned off
    // by a device policy is not a page on HTTP.
    const failure = cameraError('disabled');
    assert.ok(failure instanceof CallFailedError);
    assert.match(failure.message, /turned off/);
    assert.doesNotMatch(failure.message, /HTTPS|page/);
  });

  it('names HTTPS where the page has no media devices', async () => {
    const page = new FakePage();
    page.hasMediaDevices = false;
    const camera = createBrowserCamera(page.environment);

    await assert.rejects(
      camera.start(
        () => undefined,
        () => undefined,
      ),
      /HTTPS/,
    );
  });

  it('tells a start still waiting on the browser that a later one took the camera', async () => {
    const page = new FakePage();
    let open = (): void => undefined;
    page.held = new Promise((resolve) => {
      open = resolve;
    });
    const camera = createBrowserCamera(page.environment);
    const ended: unknown[] = [];
    const first = camera
      .start(
        () => undefined,
        (failure) => {
          ended.push(failure);
          // As session.camera does when its camera goes off.
          camera.stop();
        },
      )
      .then(
        () => 'resolved',
        () => 'rejected',
      );
    const second = camera.start(
      () => undefined,
      () => ended.push('second'),
    );
    open();

    assert.equal(
      await first,
      'rejected',
      'the first start is not left looking as on with no frames',
    );
    await second;
    assert.deepEqual(ended, [undefined], 'the first is told it went off');
    assert.ok(
      camera.preview.getLatestValue().stream,
      'the later start has the camera',
    );
    assert.deepEqual(
      page.streams.map((stream) => stream.track.stopped),
      [true, false],
    );
    camera.stop();
  });

  it('lets go of a camera the browser hands over after it was turned off', async () => {
    const page = new FakePage();
    let open = (): void => undefined;
    page.held = new Promise((resolve) => {
      open = resolve;
    });
    const camera = createBrowserCamera(page.environment);
    const starting = camera.start(
      () => undefined,
      () => undefined,
    );
    camera.stop();
    open();
    await starting;

    assert.equal(page.streams[0]!.track.stopped, true);
    assert.equal(camera.preview.getLatestValue().stream, undefined);
  });

  it('stays on and keeps frames while the page is hidden', async (t) => {
    const clock = useFakeClock(t);
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const frames: number[] = [];
    const ended: unknown[] = [];
    await camera.start(
      ({ id }) => frames.push(id),
      (failure) => ended.push(failure),
    );
    page.hide();
    clock.tick(CameraFrames.every);
    await clock.advance(0);

    assert.deepEqual(frames, [1]);
    assert.deepEqual(ended, []);
    assert.equal(page.streams[0]!.track.stopped, false);
    assert.notEqual(camera.preview.getLatestValue().stream, undefined);
    camera.stop();
  });

  it('comes on when the page was hidden while it started', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const ended: unknown[] = [];
    let open = (): void => undefined;
    page.held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const starting = camera.start(
      () => undefined,
      (failure) => ended.push(failure),
    );
    page.hide();
    open();
    await starting;

    assert.deepEqual(ended, []);
    assert.equal(page.streams[0]!.track.stopped, false);
    assert.notEqual(camera.preview.getLatestValue().stream, undefined);
    camera.stop();
  });

  it('keeps no frame while the browser holds the pictures back', async (t) => {
    const clock = useFakeClock(t);
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const frames: number[] = [];
    await camera.start(
      ({ id }) => frames.push(id),
      () => undefined,
    );
    const { track } = page.streams[0]!;
    track.muted = true;
    clock.tick(CameraFrames.every);
    await clock.advance(0);
    assert.deepEqual(frames, []);

    track.muted = false;
    clock.tick(CameraFrames.every);
    await clock.advance(0);
    assert.deepEqual(frames, [1]);
    camera.stop();
  });

  it('goes off without a failure when the page leaves', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const ended: unknown[] = [];
    await camera.start(
      () => undefined,
      (failure) => ended.push(failure),
    );
    page.window.dispatchEvent(new Event('pagehide'));

    assert.deepEqual(ended, [undefined]);
    assert.equal(page.streams[0]!.track.stopped, true);
    assert.equal(camera.preview.getLatestValue().stream, undefined);
  });

  it('goes off with a failure when the camera goes away', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const ended: unknown[] = [];
    await camera.start(
      () => undefined,
      (failure) => ended.push(failure),
    );
    page.streams[0]!.track.ended();

    assert.equal(ended.length, 1);
    assert.match(String((ended[0] as Error).message), /went away/);
    // Once: what it did after it went off is not news.
    page.window.dispatchEvent(new Event('pagehide'));
    assert.equal(ended.length, 1);
  });

  it('shows the stream to preview, mirrored for a lens facing the person', async () => {
    for (const [facing, mirrored] of [
      ['environment', false],
      ['user', true],
      [undefined, true],
    ] as const) {
      const page = new FakePage();
      page.facingMode = facing;
      const camera = createBrowserCamera(page.environment);
      await camera.start(
        () => undefined,
        () => undefined,
      );
      const { stream, mirrored: shown } = camera.preview.getLatestValue();
      assert.equal(stream, page.streams[0] as unknown as MediaStream);
      assert.equal(shown, mirrored, String(facing));
      camera.stop();
    }
  });

  it('turns off for whoever had it when another turns it on', async () => {
    const page = new FakePage();
    const camera = createBrowserCamera(page.environment);
    const first: unknown[] = [];
    await camera.start(
      () => undefined,
      (failure) => first.push(failure),
    );
    await camera.start(
      () => undefined,
      () => undefined,
    );

    assert.deepEqual(first, [undefined]);
    assert.equal(page.streams[0]!.track.stopped, true);
    assert.equal(page.streams[1]!.track.stopped, false);
    camera.stop();
  });
});
