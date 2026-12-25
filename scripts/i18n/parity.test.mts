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
  'common.save.label',
  'composer.agentActions.accessibilityLabel',
  'composer.attachment.removed.accessibilityLabel',
  'composer.attachments.leftOut.error_one',
  'composer.attachments.leftOut.error_other',
  'composer.attachments.limitReached.error',
  'composer.chatOptions.accessibilityLabel',
  'composer.dictation.deniedBrowser.error',
  'composer.files.onlyOne.error',
  'composer.files.tooLarge.error',
  'composer.files.unsupported.error',
  'composer.photos.failed.error_one',
  'composer.photos.failed.error_other',
  'composer.photos.unsupported.error',
  'history.close.label',
  'history.sidebar.label',
  'message.edit.accessibilityLabel',
  'message.markdown.footnoteBack.accessibilityLabel',
  'message.markdown.footnotes.label',
  'message.markdown.imageLink.accessibilityLabel',
  'message.media.loading.label',
  'message.media.next.label',
  'message.media.previous.label',
  'message.media.showMore.accessibilityLabel',
  'message.media.videoFailed.accessibilityLabel',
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
  // React Native plays the call through WebRTC, which no autoplay policy blocks.
  'voice.resumeAudio.accessibilityLabel',
];
const REACT_NATIVE_ONLY: readonly string[] = [
  'common.pause.label',
  'common.play.label',
  'composer.dictation.deniedSettings.error',
  'composer.editing.cancel.accessibilityLabel',
  'composer.editing.label',
  'composer.file.failed.error',
  'composer.file.tooLarge.error',
  'composer.file.unsupported.error',
  'composer.photo.accessibilityLabel',
  'composer.photo.loading.accessibilityLabel',
  'composer.photo.remove.accessibilityLabel',
  'composer.photos.chooseAgain.label',
  'history.rename.save.label',
  'history.rename.title',
  'message.attachment.file.label',
  'message.media.imageCount.label_one',
  'message.media.imageCount.label_other',
  'message.media.itemCount.label_one',
  'message.media.itemCount.label_other',
  'message.media.nextImage.label',
  'message.media.previousImage.label',
  'message.media.retryVideo.accessibilityHint',
  'message.media.saved.label',
  'message.media.video.label',
  'message.media.videoFailed.label',
  'message.media.videoPosition.accessibilityLabel',
  'message.unsupportedStep.text',
  'toolCall.authorization.expiredTryAgain.text',
  'toolCall.authorization.failed.title',
  'toolCall.authorization.failedTryAgain.text',
  'toolCall.status.completed.label',
  'toolCall.status.declined.label',
  'toolCall.status.running.label',
  'voice.bar.muted.label',
  'voice.bar.open.accessibilityHint',
  'voice.bar.title',
  'voice.call.assistant.title',
  'voice.call.cancelled.label',
  'voice.call.connecting.label',
  'voice.call.duration.label',
  'voice.call.failed.label',
  'voice.chatPrompt.options.label_one',
  'voice.chatPrompt.options.label_other',
  'voice.chatPrompt.something.label',
  'voice.microphoneNeeded.error',
  'voice.openChat.accessibilityLabel',
  'voice.permission.continue.label',
  'voice.permission.description',
  'voice.permission.notNow.label',
  'voice.permission.title',
  'voice.thinking.text',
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
