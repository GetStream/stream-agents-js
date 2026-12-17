const { withAndroidManifest } = require('./configPlugins');

/**
 * Adds the `RECORD_AUDIO` permission dictation needs. Voice adds nothing here: the package's own
 * manifest declares its foreground service and permissions, merged only into apps with WebRTC.
 */
const withStreamAndroidManifest = (configuration) =>
  withAndroidManifest(configuration, (config) => {
    const manifest = config.modResults.manifest;

    if (!Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = [];
    }
    const permissions = manifest['uses-permission'];
    const hasRecordAudio = permissions.some(
      (item) => item.$?.['android:name'] === 'android.permission.RECORD_AUDIO',
    );
    if (!hasRecordAudio) {
      permissions.push({
        $: { 'android:name': 'android.permission.RECORD_AUDIO' },
      });
    }

    return config;
  });

module.exports = withStreamAndroidManifest;
