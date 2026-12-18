require "json"
require "pathname"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "stream-agents-react-native"
  # CocoaPods resolves a pod given by path only at a release version: a prerelease such as the
  # package's `0.0.0-development` fails `pod install` with "could not find compatible versions".
  s.version      = package["version"].sub(/-.*\z/, "")
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = "Stream"

  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/GetStream/stream-agents-js.git", :tag => "@stream-io/stream-agents-react-native@#{s.version}" }
  s.source_files = "ios/**/*.{h,m,mm,swift}"
  # The protocols in `ios/interfaces/include` stay public so the Swift sources can conform to them.
  # They import only Foundation.
  s.private_header_files = "ios/*.h"

  # An opt-in of the app's, `name` (such as `enableDictation`), read from any of:
  #   - `$StreamAgents<Name> = true` in the Podfile (before `use_native_modules!`), such as
  #     `$StreamAgentsEnableDictation`
  #   - `"stream-agents.<name>": "true"` in Podfile.properties.json (set by the Expo plugin)
  #   - the `STREAM_AGENTS_<NAME>=1` environment variable during `pod install`, such as
  #     `STREAM_AGENTS_ENABLE_DICTATION`
  #   - `"stream-agents": { "<name>": true }` in the app's package.json, which Swift Package Manager
  #     builds read as well (see Package.swift)
  opted_in = lambda do |name|
    global = "$StreamAgents#{name[0].upcase}#{name[1..]}"
    variable = "STREAM_AGENTS_#{name.gsub(/([A-Z])/, '_\\1').upcase}"
    podfile =
      begin
        if !eval("defined?(#{global})").nil? && !eval(global).nil?
          eval(global).to_s == "true"
        elsif ENV[variable]
          ["1", "true"].include?(ENV[variable])
        else
          properties_path = File.join(Pod::Config.instance.installation_root.to_s, "Podfile.properties.json")
          File.exist?(properties_path) &&
            JSON.parse(File.read(properties_path))["stream-agents.#{name}"].to_s == "true"
        end
      rescue StandardError
        false
      end
    # The app's package.json is the closest one above the Podfile that has a `stream-agents` section.
    package_json =
      begin
        directory = Pathname.new(Pod::Config.instance.installation_root.to_s).expand_path
        config = nil
        until config || directory.root?
          file = directory + "package.json"
          config = JSON.parse(file.read)["stream-agents"] if file.file?
          config = nil unless config.is_a?(Hash)
          directory = directory.parent
        end
        config ? config[name] == true : false
      rescue StandardError
        false
      end
    podfile || package_json
  end

  # Dictation (the composer's speech-to-text) references the Speech framework, and App Store Connect
  # requires a speech recognition usage description from every app whose binary does. It is therefore
  # only compiled into apps that opt in, with `enableDictation` (see `opted_in`).
  dictation_enabled = opted_in.call("enableDictation")

  # The camera the agent looks through on a voice call (`StreamAgentsCamera`) reaches the camera, and
  # App Store Connect asks every app whose binary does for a camera usage description, so it too is
  # compiled only into apps that opt in, with `enableCamera` (the Expo plugin's `camera: true`). Its
  # preview (`StreamAgentsCameraPreview*`) is always compiled: it only draws the module's session, and
  # codegen names every component in the app's component provider, which a missing class fails.
  camera_enabled = opted_in.call("enableCamera")

  # `StreamAgentsAgent` (the install id and tool-call sign-ins) opens sign-ins in
  # `ASWebAuthenticationSession`, which needs no usage description, so it is always compiled.
  # `StreamAgentsAudio` (the audio session of a voice call on `./voice`) works through WebRTC's
  # `RTCAudioSession` and audio device module, so it is compiled only into apps that have WebRTC:
  # `@stream-io/react-native-webrtc-audio-only` or the full `@stream-io/react-native-webrtc`. Both
  # are the same pod, `stream-react-native-webrtc`.
  webrtc_installed =
    begin
      root = Pod::Config.instance.installation_root.to_s
      script = "for (const name of ['@stream-io/react-native-webrtc-audio-only', '@stream-io/react-native-webrtc']) { try { process.stdout.write(require.resolve(name + '/package.json', { paths: [process.argv[1]] })); break } catch (e) {} }"
      !IO.popen(["node", "-e", script, root], err: File::NULL, &:read).to_s.strip.empty?
    rescue StandardError
      false
    end

  excluded = []
  if dictation_enabled
    s.frameworks = ["AuthenticationServices", "ImageIO", "Speech"]
  else
    s.frameworks = ["AuthenticationServices", "ImageIO"]
    excluded += ["ios/StreamAgentsDictation.h", "ios/StreamAgentsDictation.mm", "ios/StreamAgentsDictationModule.swift"]
  end
  if webrtc_installed
    s.dependency "stream-react-native-webrtc"
  else
    excluded += ["ios/StreamAgentsAudio*"]
  end
  unless camera_enabled
    excluded += ["ios/StreamAgentsCamera.h", "ios/StreamAgentsCamera.mm", "ios/StreamAgentsCameraModule.swift"]
  end
  s.exclude_files = excluded unless excluded.empty?

  install_modules_dependencies(s)
end
