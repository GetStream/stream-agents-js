// Run against a freshly started debug assistant with a draft and the software keyboard open.
// Use ANDROID_SERIAL to choose the emulator. These checks do not send or change the draft.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' });

test('Android exposes the Send button inside the composer above the keyboard', () => {
  assert.match(adb('shell', 'dumpsys', 'input_method'), /mInputShown=true/);
  const tree = adb('exec-out', 'uiautomator', 'dump', '/dev/tty');
  const bounds = (id) => {
    const node = tree
      .split('<node ')
      .find((row) => row.includes('resource-id="' + id + '"'));
    const box = node?.match(/bounds="([^"]+)"/)?.[1];
    assert.ok(box, 'Missing ' + id);
    const [left, top, right, bottom] = box.match(/-?\d+/g).map(Number);
    assert.ok(left < right && top < bottom, id + ' has invalid bounds ' + box);
    return { left, top, right, bottom };
  };
  const send = bounds('ai-composer-send');
  const composer = bounds('ai-composer-sticky');
  assert.ok(send.left >= composer.left && send.right <= composer.right);
  assert.ok(send.top >= composer.top && send.bottom <= composer.bottom);
});
