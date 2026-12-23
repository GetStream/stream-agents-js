const { withAndroidManifest } = require('./configPlugins');

/**
 * Adds the `RECORD_AUDIO` permission dictation needs, and `CAMERA` for the camera the agent looks
 * through on a voice call when the app opts into it. Voice adds nothing here: the package's own
 * manifest declares its foreground service and permissions, merged only into apps with WebRTC.
 */
const withStreamAndroidManifest = (
  configuration,
  { dictation = true, camera = false } = {},
) =>
  withAndroidManifest(configuration, (config) => {
    const manifest = config.modResults.manifest;

    if (!Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = [];
    }
    const permissions = manifest['uses-permission'];
    const add = (name) => {
      if (!permissions.some((item) => item.$?.['android:name'] === name)) {
        permissions.push({ $: { 'android:name': name } });
      }
    };
    if (dictation) {
      add('android.permission.RECORD_AUDIO');
    }
    if (camera) {
      add('android.permission.CAMERA');
      if (!Array.isArray(manifest['uses-feature'])) {
        manifest['uses-feature'] = [];
      }
      const features = manifest['uses-feature'];
      // `CAMERA` alone makes Google Play require these two, which would hide the app from devices
      // without a back camera.
      for (const name of [
        'android.hardware.camera',
        'android.hardware.camera.autofocus',
      ]) {
        if (!features.some((item) => item.$?.['android:name'] === name)) {
          features.push({
            $: { 'android:name': name, 'android:required': 'false' },
          });
        }
      }
    }

    return config;
  });

module.exports = withStreamAndroidManifest;
