/**
 * @jest-environment ./tests/skiaEnvironment.js
 */

jest.mock('@stream-io/stream-agents/voice', () => ({
  ...jest.requireActual('@stream-io/stream-agents/voice'),
  setSdkInfo: jest.fn(),
}));

jest.mock('@shopify/react-native-skia', () =>
  require('@shopify/react-native-skia/lib/module/mock').Mock(
    (globalThis as { CanvasKit?: unknown }).CanvasKit,
  ),
);

jest.mock('../src/native-specs/NativeStreamAgentsAudio', () => ({
  __esModule: true,
  default: { start: jest.fn(), stop: jest.fn() },
}));

describe('the voice entry', () => {
  it('reports its calls as the React Native SDK, at this package release', () => {
    const { setSdkInfo } = jest.requireMock(
      '@stream-io/stream-agents/voice',
    ) as {
      setSdkInfo: jest.Mock;
    };
    const { version } = require('../package.json') as { version: string };

    // As stream-video-js's React Native SDK does as it loads: not core's version, nor `REACT`.
    jest.isolateModules(() => {
      require('../src/voice');
    });

    expect(setSdkInfo).toHaveBeenCalledTimes(1);
    expect(setSdkInfo).toHaveBeenCalledWith({ type: 'REACT_NATIVE', version });
  });
});
