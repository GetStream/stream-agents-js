import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { VERSION } from '../../src/backend/client-info.js';
import {
  browserDetails,
  fromUserAgent,
} from '../../src/call/browser-details.js';
import {
  coordinatorUserAgent,
  getClientDetails,
  getSdkInfo,
  getStreamClientId,
  setSdkInfo,
} from '../../src/call/client-details.js';
import { SdkType } from '../../src/generated/sfu/video/sfu/models/models.js';
import { fakePlatform } from '../voice-call/fake-call.js';

const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const FIREFOX_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const EDGE_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86';
const CHROME_ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const SAMSUNG =
  'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';

describe('client details: which SDK calls', () => {
  afterEach(() => setSdkInfo({ type: 'PLAIN_JAVASCRIPT', version: VERSION }));

  it('is this package alone, at its own release, until a UI SDK says otherwise', () => {
    const [major = '0', minor = '0', patch = '0'] = VERSION.split('.');
    assert.deepEqual(getSdkInfo(), {
      type: SdkType.PLAIN_JAVASCRIPT,
      major,
      minor,
      patch,
    });
    assert.equal(
      coordinatorUserAgent(),
      `stream-video-js-v${major}.${minor}.${patch}|client_bundle=browser`,
    );
    assert.equal(
      getStreamClientId(getSdkInfo()),
      `stream-video-js-v${major}.${minor}.${patch}`,
    );
  });

  it('reports the React SDK at its own release', () => {
    setSdkInfo({ type: 'REACT', version: '0.4.2' });

    assert.deepEqual(getSdkInfo(), {
      type: SdkType.REACT,
      major: '0',
      minor: '4',
      patch: '2',
    });
    assert.equal(
      coordinatorUserAgent(),
      'stream-video-js-v0.4.2|client_bundle=browser',
    );
    assert.equal(getStreamClientId(getSdkInfo()), 'stream-video-react-v0.4.2');
  });

  it('reports the React Native SDK at its own release, as a react-native bundle', () => {
    setSdkInfo({ type: 'REACT_NATIVE', version: '0.7.1' });

    assert.equal(getSdkInfo().type, SdkType.REACT_NATIVE);
    assert.equal(
      coordinatorUserAgent(),
      'stream-video-js-v0.7.1|client_bundle=react-native',
    );
    assert.equal(
      getStreamClientId(getSdkInfo()),
      'stream-video-react-native-v0.7.1',
    );
  });

  it('sends the SDK with what the platform says, and the browser where there is one', async () => {
    setSdkInfo({ type: 'REACT', version: '1.2.3' });
    const platform = {
      ...fakePlatform(),
      clientDetails: () => browserDetails({ userAgent: CHROME_MAC }),
    };

    assert.deepEqual(await getClientDetails(platform), {
      sdk: { type: SdkType.REACT, major: '1', minor: '2', patch: '3' },
      os: { name: 'macOS', version: '10.15.7', architecture: '' },
      browser: { name: 'Chrome', version: '131.0.0.0' },
      device: { name: '', version: '' },
      webrtcVersion: '131.0.0.0',
    });
    assert.equal(
      (await getClientDetails(fakePlatform())).browser,
      undefined,
      'none on React Native',
    );
  });
});

describe('client details: the browser', () => {
  it('reads the browsers a call runs in from the user-agent string', () => {
    const cases: [string, ReturnType<typeof fromUserAgent>][] = [
      [
        SAFARI_IPHONE,
        {
          browser: { name: 'Mobile Safari', version: '17.5' },
          os: { name: 'iOS', version: '17.5' },
          device: 'Apple iPhone mobile',
          architecture: '',
        },
      ],
      [
        SAFARI_MAC,
        {
          browser: { name: 'Safari', version: '17.5' },
          os: { name: 'macOS', version: '14.5' },
          device: '',
          architecture: '',
        },
      ],
      [
        FIREFOX_WINDOWS,
        {
          browser: { name: 'Firefox', version: '133.0' },
          os: { name: 'Windows', version: '10' },
          device: '',
          architecture: 'amd64',
        },
      ],
      [
        EDGE_WINDOWS,
        {
          browser: { name: 'Edge', version: '131.0.2903.86' },
          os: { name: 'Windows', version: '10' },
          device: '',
          architecture: 'amd64',
        },
      ],
      [
        CHROME_ANDROID,
        {
          browser: { name: 'Mobile Chrome', version: '131.0.0.0' },
          os: { name: 'Android', version: '14' },
          device: 'Pixel 8 mobile',
          architecture: '',
        },
      ],
      [
        SAMSUNG,
        {
          browser: { name: 'Samsung Internet', version: '26.0' },
          os: { name: 'Android', version: '14' },
          device: 'SM-S918B mobile',
          architecture: '',
        },
      ],
    ];
    for (const [userAgent, expected] of cases) {
      assert.deepEqual(fromUserAgent(userAgent), expected, userAgent);
    }
  });

  it('takes the browser and the OS from the client hints, past Chromium and GREASE brands', async () => {
    const details = await browserDetails({
      userAgent: CHROME_MAC,
      userAgentData: {
        getHighEntropyValues: async () => ({
          platform: 'macOS',
          platformVersion: '15.1.0',
          fullVersionList: [
            { brand: 'Not)A;Brand', version: '99.0.0.0' },
            { brand: 'Chromium', version: '131.0.6778.86' },
            { brand: 'Brave', version: '131.0.6778.86' },
          ],
        }),
      },
    });

    assert.deepEqual(details.browser, {
      name: 'Brave',
      version: '131.0.6778.86',
    });
    assert.deepEqual(details.os, {
      name: 'macOS',
      version: '15.1.0',
      architecture: '',
    });
    assert.equal(details.webrtcVersion, '131.0.6778.86');
    assert.equal(details.webrtcAudioOnly, false);
  });

  it('falls back to the user-agent string when the client hints fail', async () => {
    const details = await browserDetails({
      userAgent: FIREFOX_WINDOWS,
      userAgentData: {
        getHighEntropyValues: () => Promise.reject(new Error('not allowed')),
      },
    });

    assert.deepEqual(details.browser, { name: 'Firefox', version: '133.0' });
    assert.equal(details.os.name, 'Windows');
  });

  it('names the browser by its whole user agent when nothing in it is known', async () => {
    const details = await browserDetails({ userAgent: 'SomeBot/1.0' });
    assert.equal(details.browser?.name, 'SomeBot/1.0');
    assert.equal(details.browser?.version, '');
  });
});
