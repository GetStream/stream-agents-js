const { withPodfileProperties } = require('./configPlugins');

/**
 * Tells the package's podspec whether to compile the dictation module in, through the
 * `stream-agents.enableDictation` key of ios/Podfile.properties.json, and the camera module,
 * through `stream-agents.enableCamera`, which is there only while the app opts into the camera.
 */
const withStreamPodfileProperties = (configuration, props = {}) =>
  withPodfileProperties(configuration, (config) => {
    config.modResults['stream-agents.enableDictation'] = String(
      props.enableDictation !== false,
    );
    if (props.camera === true) {
      config.modResults['stream-agents.enableCamera'] = 'true';
    } else {
      delete config.modResults['stream-agents.enableCamera'];
    }
    return config;
  });

module.exports = withStreamPodfileProperties;
