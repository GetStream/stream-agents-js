/// <reference types="node" />
import fs from 'fs';
import os from 'os';
import path from 'path';

type Config = { name: string; slug: string; applied?: string[] };

// The `expo` of an app being configured, whose config plugin helpers say which of them ran.
const EXPO_CONFIG_PLUGINS = `
const recorded = (file) => (config) => ({ ...config, applied: [...(config.applied || []), file] });
module.exports = {
  createRunOncePlugin: (plugin) => plugin,
  withPlugins: (config, plugins) => plugins.reduce((next, [plugin, props]) => plugin(next, props), config),
  withAndroidManifest: recorded("AndroidManifest.xml"),
  withInfoPlist: recorded("Info.plist"),
  withPodfileProperties: recorded("Podfile.properties.json"),
};
`;

describe('the config plugin', () => {
  const cwd = process.cwd();
  let app: string;

  beforeEach(() => {
    app = fs.mkdtempSync(path.join(os.tmpdir(), 'stream-agents-app-'));
    const expo = path.join(app, 'node_modules', 'expo');
    fs.mkdirSync(expo, { recursive: true });
    fs.writeFileSync(
      path.join(expo, 'package.json'),
      JSON.stringify({ name: 'expo', version: '58.0.0' }),
    );
    fs.writeFileSync(path.join(expo, 'config-plugins.js'), EXPO_CONFIG_PLUGINS);
    // Expo's CLI configures the app it runs in.
    process.chdir(app);
  });

  afterEach(() => {
    process.chdir(cwd);
    fs.rmSync(app, { force: true, recursive: true });
  });

  it('configures an app it is linked into from a workspace, which has the only expo', () => {
    // This package has no expo of its own here, as in a workspace whose apps keep theirs.
    const withStreamAgents = require('../app.plugin.js') as (
      config: Config,
      props?: object,
    ) => Config;
    expect(withStreamAgents({ name: 'app', slug: 'app' }).applied).toEqual([
      'Info.plist',
      'Podfile.properties.json',
      'AndroidManifest.xml',
    ]);
  });
});

describe('the microphone entries', () => {
  type App = {
    name: string;
    slug: string;
    infoPlist: Record<string, unknown>;
    manifest: {
      'uses-permission'?: { $: Record<string, string> }[];
      application: { service?: { $: Record<string, string> }[] }[];
    };
    podfileProperties: Record<string, string>;
  };

  // Expo's helpers, running each mod on the app's files as they are.
  const configure = (props?: object, infoPlist: object = {}): App => {
    let configured: App | undefined;
    jest.isolateModules(() => {
      jest.doMock('../plugin/configPlugins', () => ({
        createRunOncePlugin: (plugin: unknown) => plugin,
        withPlugins: (
          config: App,
          plugins: [(config: App, props: object) => App, object][],
        ) => plugins.reduce((next, [plugin, p]) => plugin(next, p), config),
        withInfoPlist: (
          config: App,
          mod: (c: { modResults: object }) => unknown,
        ) => {
          mod({ modResults: config.infoPlist });
          return config;
        },
        withAndroidManifest: (
          config: App,
          mod: (c: { modResults: { manifest: object } }) => unknown,
        ) => {
          mod({ modResults: { manifest: config.manifest } });
          return config;
        },
        withPodfileProperties: (
          config: App,
          mod: (c: { modResults: object }) => unknown,
        ) => {
          mod({ modResults: config.podfileProperties });
          return config;
        },
      }));
      const withStreamAgents = require('../plugin') as (
        config: App,
        props?: object,
      ) => App;
      configured = withStreamAgents(
        {
          name: 'app',
          slug: 'app',
          infoPlist: { ...infoPlist },
          manifest: { application: [{}] },
          podfileProperties: {},
        },
        props,
      );
    });
    return configured!;
  };

  const permissions = (app: App) =>
    (app.manifest['uses-permission'] ?? []).map(({ $ }) => $['android:name']);

  it('adds the background audio mode for voice, and nothing on Android, whose manifest the package declares', () => {
    const app = configure(
      { enableVoice: true },
      { UIBackgroundModes: ['fetch'] },
    );
    expect(app.infoPlist).toMatchObject({
      NSMicrophoneUsageDescription: expect.stringContaining('talk with'),
      NSSpeechRecognitionUsageDescription: expect.any(String),
      UIBackgroundModes: ['fetch', 'audio'],
    });
    // Dictation's: voice's service and permissions come from the package's own manifest.
    expect(permissions(app)).toEqual(['android.permission.RECORD_AUDIO']);
    expect(app.manifest.application[0]!.service).toBeUndefined();
  });

  it('leaves the voice entries out without voice, and keeps what the app set', () => {
    const app = configure(
      { enableVoice: false },
      { NSMicrophoneUsageDescription: 'Ours' },
    );
    expect(app.infoPlist).toEqual({
      NSMicrophoneUsageDescription: 'Ours',
      NSSpeechRecognitionUsageDescription: expect.any(String),
    });
    expect(permissions(app)).toEqual(['android.permission.RECORD_AUDIO']);
  });

  it('sets up the microphone for voice without dictation', () => {
    const app = configure({
      enableDictation: false,
      enableVoice: true,
      microphoneUsageDescription: 'To talk',
    });
    expect(app.infoPlist).toEqual({
      NSMicrophoneUsageDescription: 'To talk',
      UIBackgroundModes: ['audio'],
    });
    expect(app.podfileProperties).toEqual({
      'stream-agents.enableDictation': 'false',
    });
    expect(permissions(app)).toEqual([]);
  });

  it('sets up neither without dictation or voice', () => {
    const app = configure({ enableDictation: false, enableVoice: false });
    expect(app.infoPlist).toEqual({});
    expect(permissions(app)).toEqual([]);
  });
});

describe('the camera entries', () => {
  type App = {
    name: string;
    slug: string;
    infoPlist: Record<string, unknown>;
    manifest: {
      'uses-permission'?: { $: Record<string, string> }[];
      'uses-feature'?: { $: Record<string, string> }[];
    };
    podfileProperties: Record<string, string>;
  };

  const configure = (
    props?: object,
    infoPlist: object = {},
    podfileProperties: Record<string, string> = {},
  ): App => {
    let configured: App | undefined;
    jest.isolateModules(() => {
      jest.doMock('../plugin/configPlugins', () => ({
        createRunOncePlugin: (plugin: unknown) => plugin,
        withPlugins: (
          config: App,
          plugins: [(config: App, props: object) => App, object][],
        ) => plugins.reduce((next, [plugin, p]) => plugin(next, p), config),
        withInfoPlist: (
          config: App,
          mod: (c: { modResults: object }) => unknown,
        ) => {
          mod({ modResults: config.infoPlist });
          return config;
        },
        withAndroidManifest: (
          config: App,
          mod: (c: { modResults: { manifest: object } }) => unknown,
        ) => {
          mod({ modResults: { manifest: config.manifest } });
          return config;
        },
        withPodfileProperties: (
          config: App,
          mod: (c: { modResults: object }) => unknown,
        ) => {
          mod({ modResults: config.podfileProperties });
          return config;
        },
      }));
      const withStreamAgents = require('../plugin') as (
        config: App,
        props?: object,
      ) => App;
      configured = withStreamAgents(
        {
          name: 'app',
          slug: 'app',
          infoPlist: { ...infoPlist },
          manifest: {},
          podfileProperties: { ...podfileProperties },
        },
        props,
      );
    });
    return configured!;
  };

  const permissions = (app: App) =>
    (app.manifest['uses-permission'] ?? []).map(({ $ }) => $['android:name']);

  it('declares no camera unless the app opts in', () => {
    const app = configure({ enableVoice: true });
    expect(app.infoPlist.NSCameraUsageDescription).toBeUndefined();
    expect(permissions(app)).not.toContain('android.permission.CAMERA');
    expect(app.manifest['uses-feature']).toBeUndefined();
    expect(app.podfileProperties['stream-agents.enableCamera']).toBeUndefined();
  });

  it('declares the camera, and compiles its iOS module in, with camera: true', () => {
    const app = configure({ enableVoice: true, camera: true });
    expect(app.infoPlist.NSCameraUsageDescription).toEqual(
      expect.stringContaining('camera'),
    );
    expect(permissions(app)).toEqual([
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
    ]);
    expect(app.podfileProperties['stream-agents.enableCamera']).toBe('true');
  });

  it('keeps the app installable on devices without a camera', () => {
    const app = configure({ camera: true });
    expect(app.manifest['uses-feature']).toEqual([
      {
        $: {
          'android:name': 'android.hardware.camera',
          'android:required': 'false',
        },
      },
      {
        $: {
          'android:name': 'android.hardware.camera.autofocus',
          'android:required': 'false',
        },
      },
    ]);
  });

  it('keeps the camera description the app has, unless it passes its own', () => {
    expect(
      configure({ camera: true }, { NSCameraUsageDescription: 'Ours' })
        .infoPlist.NSCameraUsageDescription,
    ).toBe('Ours');
    expect(
      configure(
        { camera: true, cameraUsageDescription: 'To show it' },
        { NSCameraUsageDescription: 'Ours' },
      ).infoPlist.NSCameraUsageDescription,
    ).toBe('To show it');
  });

  it('declares only the camera with neither dictation nor voice', () => {
    const app = configure({
      camera: true,
      enableDictation: false,
      enableVoice: false,
    });
    expect(app.infoPlist).toEqual({
      NSCameraUsageDescription: expect.any(String),
    });
    expect(permissions(app)).toEqual(['android.permission.CAMERA']);
  });

  it('takes the iOS module out again once the app opts out', () => {
    const app = configure(
      { enableVoice: true },
      {},
      { 'stream-agents.enableCamera': 'true' },
    );
    expect(app.podfileProperties['stream-agents.enableCamera']).toBeUndefined();
  });
});
