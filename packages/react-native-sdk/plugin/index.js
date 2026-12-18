const { createRunOncePlugin, withPlugins } = require('./configPlugins');

const pkg = require('../package.json');

const withAndroidManifestPermissions = require('./withAndroidManifest');
const withiOSInfoPlist = require('./withiOSInfoPlist');
const withPodfileProperties = require('./withPodfileProperties');
const { voiceEnabled } = require('./voice');

/**
 * Config plugin of `@stream-io/stream-agents-react-native`. It sets up the microphone for the
 * composer's dictation (`SpeechToTextButton`, the `useDictation` hooks) and for voice calls on
 * `@stream-io/stream-agents/voice`, and, opted into, the camera the agent looks through on a call:
 *
 * - iOS: compiles the dictation module in (it is left out by default, see the podspec) and adds the
 *   microphone and speech recognition usage descriptions; for voice, the `audio` background mode;
 *   for the camera, compiles its module in and adds the camera usage description.
 * - Android: adds the `RECORD_AUDIO` permission for dictation, and `CAMERA` for the camera. Voice
 *   needs nothing here: the package's own manifest declares its `microphone` foreground service and
 *   permissions, merged only into apps with WebRTC.
 *
 * Props:
 * - `enableDictation` (default `true`): set to `false` to leave dictation out.
 * - `enableVoice` (default: whether the app has `@stream-io/react-native-webrtc-audio-only` or
 *   `@stream-io/react-native-webrtc`): set to `false` to leave iOS's voice entries out.
 * - `camera` (default `false`): set to `true` to let the agent look through the camera on a voice
 *   call (`setCameraEnabled`, `VoiceView`'s `camera`). Without it, the app declares no camera.
 * - `microphoneUsageDescription` (`dictationMicrophoneUsageDescription` before it),
 *   `dictationSpeechRecognitionUsageDescription`, `cameraUsageDescription`: the iOS usage
 *   descriptions; defaults are used when the app does not define its own.
 *
 * @type {import('expo/config-plugins').ConfigPlugin<{
 *   enableDictation?: boolean;
 *   enableVoice?: boolean;
 *   camera?: boolean;
 *   microphoneUsageDescription?: string;
 *   dictationMicrophoneUsageDescription?: string;
 *   dictationSpeechRecognitionUsageDescription?: string;
 *   cameraUsageDescription?: string;
 * } | void>}
 */
const withStreamAgents = (config, props = {}) => {
  const options = props ?? {};
  const dictation = options.enableDictation !== false;
  const voice = voiceEnabled(options);
  const camera = options.camera === true;
  if (!dictation && !voice && !camera) {
    return withPodfileProperties(config, options);
  }
  const wanted = { ...options, dictation, voice, camera };

  return withPlugins(config, [
    // ios
    [withiOSInfoPlist, wanted],
    [withPodfileProperties, options],
    // android
    ...(dictation || camera
      ? [[withAndroidManifestPermissions, { dictation, camera }]]
      : []),
  ]);
};

module.exports = createRunOncePlugin(withStreamAgents, pkg.name, pkg.version);
