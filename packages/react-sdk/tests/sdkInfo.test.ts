import { describe, expect, it } from 'vitest';

import { getSdkInfo } from '../../core/src/call/client-details.js';
import { SdkType } from '../../core/src/generated/sfu/video/sfu/models/models.js';
import manifest from '../package.json' with { type: 'json' };

describe('./voice', () => {
  it('says calls come from the React SDK, and which version, once loaded', async () => {
    await import('../src/voice.js');

    const [major, minor, patch] = manifest.version.split('.');
    expect(getSdkInfo()).toEqual({ type: SdkType.REACT, major, minor, patch });
  });
});
