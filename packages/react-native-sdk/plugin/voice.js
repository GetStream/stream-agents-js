/**
 * Whether the app being configured has WebRTC for voice on `@stream-io/stream-agents/voice`:
 * `@stream-io/react-native-webrtc-audio-only`, or the full `@stream-io/react-native-webrtc`. The
 * podspec compiles the audio session in by the same test.
 */
const hasWebRTC = (root = process.cwd()) =>
  [
    '@stream-io/react-native-webrtc-audio-only',
    '@stream-io/react-native-webrtc',
  ].some((name) => {
    try {
      require.resolve(`${name}/package.json`, { paths: [root] });
      return true;
    } catch {
      return false;
    }
  });

/** Voice is set up where the app asks for it, or by default where it has WebRTC. */
const voiceEnabled = (props = {}) =>
  typeof props.enableVoice === 'boolean' ? props.enableVoice : hasWebRTC();

module.exports = { hasWebRTC, voiceEnabled };
