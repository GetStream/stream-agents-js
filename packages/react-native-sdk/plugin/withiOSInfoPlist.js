const { withInfoPlist } = require('./configPlugins');

const DICTATION_MICROPHONE_USAGE_DESCRIPTION =
  '$(PRODUCT_NAME) uses the microphone to transcribe your voice into messages.';
const VOICE_MICROPHONE_USAGE_DESCRIPTION =
  '$(PRODUCT_NAME) uses the microphone to talk with the assistant and to transcribe your voice into messages.';
const DEFAULT_SPEECH_RECOGNITION_USAGE_DESCRIPTION =
  '$(PRODUCT_NAME) uses speech recognition to transcribe your voice into messages.';
const CAMERA_USAGE_DESCRIPTION =
  '$(PRODUCT_NAME) uses the camera to show the assistant what you are looking at during a call.';

/**
 * Adds what the microphone needs on iOS: the usage descriptions for dictation and voice and, for
 * voice, the `audio` background mode that keeps a call heard while the app is in the background.
 * With `camera`, adds the camera usage description too. Explicit props win; otherwise descriptions
 * the app already defines are kept, and defaults are only added when there are none, since App
 * Store Connect rejects binaries that reference the Speech framework, the microphone or the camera
 * without one.
 */
const withiOSInfoPlist = (configuration, props = {}) =>
  withInfoPlist(configuration, (config) => {
    const infoPlist = config.modResults;

    const {
      camera,
      cameraUsageDescription,
      dictation,
      dictationMicrophoneUsageDescription,
      dictationSpeechRecognitionUsageDescription,
      microphoneUsageDescription,
      voice,
    } = props;

    if (camera) {
      if (typeof cameraUsageDescription === 'string') {
        infoPlist.NSCameraUsageDescription = cameraUsageDescription;
      } else if (!infoPlist.NSCameraUsageDescription) {
        infoPlist.NSCameraUsageDescription = CAMERA_USAGE_DESCRIPTION;
      }
    }

    if (!dictation && !voice) {
      return config;
    }

    const microphone =
      microphoneUsageDescription ?? dictationMicrophoneUsageDescription;
    if (typeof microphone === 'string') {
      infoPlist.NSMicrophoneUsageDescription = microphone;
    } else if (!infoPlist.NSMicrophoneUsageDescription) {
      infoPlist.NSMicrophoneUsageDescription = voice
        ? VOICE_MICROPHONE_USAGE_DESCRIPTION
        : DICTATION_MICROPHONE_USAGE_DESCRIPTION;
    }

    if (dictation) {
      if (typeof dictationSpeechRecognitionUsageDescription === 'string') {
        infoPlist.NSSpeechRecognitionUsageDescription =
          dictationSpeechRecognitionUsageDescription;
      } else if (!infoPlist.NSSpeechRecognitionUsageDescription) {
        infoPlist.NSSpeechRecognitionUsageDescription =
          DEFAULT_SPEECH_RECOGNITION_USAGE_DESCRIPTION;
      }
    }

    if (voice) {
      const modes = Array.isArray(infoPlist.UIBackgroundModes)
        ? infoPlist.UIBackgroundModes
        : [];
      if (!modes.includes('audio')) {
        infoPlist.UIBackgroundModes = [...modes, 'audio'];
      }
    }

    return config;
  });

module.exports = withiOSInfoPlist;
