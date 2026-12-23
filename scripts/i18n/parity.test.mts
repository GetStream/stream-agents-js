import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CATALOG_PATHS,
  findConflicts,
  keysOnlyIn,
  readCatalog,
} from './parity.mts';

/**
 * Words only one platform shows, by design: what the browser or the phone has that the other
 * doesn't. A key that lands here by accident is one platform's copy of a word the other already
 * says under another key: give both the same key instead.
 */
const REACT_ONLY: readonly string[] = [
  'chart.accessibilityLabel',
  'chart.loading.label',
  'chart.withSeries.accessibilityLabel',
  'common.cancel.label',
  'common.save.label',
  'composer.agentActions.accessibilityLabel',
  'composer.attachment.removed.accessibilityLabel',
  'composer.attachments.failed.error_one',
  'composer.attachments.failed.error_other',
  'composer.attachments.leftOut.error_one',
  'composer.attachments.leftOut.error_other',
  'composer.chatOptions.accessibilityLabel',
  'composer.dictation.deniedBrowser.error',
  'composer.files.attached.accessibilityLabel_one',
  'composer.files.attached.accessibilityLabel_other',
  'composer.files.label',
  'composer.files.onlyOne.error',
  'composer.files.tooLarge.error',
  'composer.files.unsupported.error',
  'composer.photos.unsupported.error',
  'history.changeFailed.text',
  'history.close.label',
  'history.delete.description',
  'history.delete.title',
  'history.empty.description',
  'history.empty.title',
  'history.failed.title',
  'history.group.earlier',
  'history.group.pinned',
  'history.group.previous7Days',
  'history.group.today',
  'history.header.title',
  'history.newChat.label',
  'history.noResults.description',
  'history.noResults.title',
  'history.open.label',
  'history.rename.label',
  'history.row.delete.label',
  'history.row.more.label',
  'history.row.pin.label',
  'history.row.rename.label',
  'history.row.unpin.label',
  'history.search.clear.accessibilityLabel',
  'history.search.label',
  'history.sidebar.label',
  'history.untitled.label',
  'message.edit.accessibilityLabel',
  'message.markdown.footnoteBack.accessibilityLabel',
  'message.markdown.footnotes.label',
  'message.markdown.imageLink.accessibilityLabel',
  'message.media.loading.label',
  'message.media.next.label',
  'message.media.pauseVideo.label',
  'message.media.playVideo.label',
  'message.media.previous.label',
  'message.media.showMore.accessibilityLabel',
  'message.media.videoFailed.accessibilityLabel',
  'message.media.videoTile.accessibilityLabel',
  'plan.header.title',
  'plan.progress.label',
  'plan.step.done.label',
  'plan.step.inProgress.label',
  'plan.step.notStarted.label',
  'plan.step.skipped.label',
  'question.answer.label',
  'question.answered.text',
  'question.expired.text',
  'question.needsInput.label',
  'question.skip.label',
  'question.skipped.text',
  'question.submit.label',
  'toolCall.failureDetails.label',
  'toolCall.status.failed.label',
  'voice.agent.accessibilityLabel',
  'voice.muted.text',
];
const REACT_NATIVE_ONLY: readonly string[] = [
  'common.pause.label',
  'common.play.label',
  'composer.dictation.deniedSettings.error',
  'composer.editing.cancel.accessibilityLabel',
  'composer.editing.label',
  'composer.photo.accessibilityLabel',
  'composer.photo.loading.accessibilityLabel',
  'composer.photo.remove.accessibilityLabel',
  'composer.photos.accessExpired.error',
  'composer.photos.chooseAgain.label',
  'message.media.imageCount.label_one',
  'message.media.imageCount.label_other',
  'message.media.nextImage.label',
  'message.media.previousImage.label',
  'message.media.saved.label',
  'message.unsupportedStep.text',
  'toolCall.authorization.expiredTryAgain.text',
  'toolCall.authorization.failed.title',
  'toolCall.authorization.failedTryAgain.text',
  'toolCall.status.completed.label',
  'toolCall.status.declined.label',
  'toolCall.status.running.label',
  // The web's voice has no camera button: the agent looks through the phone's camera.
  'voice.cameraOff.accessibilityLabel',
  'voice.cameraOn.accessibilityLabel',
  'voice.microphoneNeeded.error',
  'voice.visualization.accessibilityLabel',
];

describe('findConflicts', () => {
  it('finds a key with different English in two catalogs', () => {
    assert.deepEqual(
      findConflicts({
        a: { 'common.send.label': 'Send', 'common.copy.label': 'Copy' },
        b: { 'common.send.label': 'Submit', 'common.copy.label': 'Copy' },
      }),
      [{ key: 'common.send.label', copies: { a: 'Send', b: 'Submit' } }],
    );
  });

  it('accepts the same key with the same English', () => {
    assert.deepEqual(
      findConflicts({ a: { k: 'Same' }, b: { k: 'Same' }, c: {} }),
      [],
    );
  });
});

describe('keysOnlyIn', () => {
  it('lists the keys the other catalog lacks', () => {
    assert.deepEqual(keysOnlyIn({ b: '', a: '', c: '' }, { c: '' }), [
      'a',
      'b',
    ]);
  });
});

describe("the views' catalogs", () => {
  const core = readCatalog(CATALOG_PATHS.core);
  const react = readCatalog(CATALOG_PATHS.react);
  const reactNative = readCatalog(CATALOG_PATHS.reactNative);

  it('give every key one English, on both platforms and in the shared core', () => {
    assert.deepEqual(findConflicts({ core, react, reactNative }), []);
  });

  it('translate the same words on both platforms, apart from the ones only one has', () => {
    assert.deepEqual(keysOnlyIn(react, reactNative), REACT_ONLY);
    assert.deepEqual(keysOnlyIn(reactNative, react), REACT_NATIVE_ONLY);
  });
});
