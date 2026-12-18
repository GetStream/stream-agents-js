import AVFoundation
import Foundation
import UIKit

/// Who holds the audio session, read by the dictation module without linking to this file: the two
/// are compiled independently (dictation only with the Speech opt-in, this module only where a WebRTC
/// package is installed), so dictation looks this class up by name and reads `isVoiceActive` through
/// key-value coding.
///
/// `isVoiceActive` is true from the moment a voice call starts taking the session until it has handed
/// it back, so dictation is refused for the whole call, with the code `voice-active` (D9).
@objc(StreamAgentsAudioSessionOwnership)
public final class StreamAgentsAudioSessionOwnership: NSObject {
    /// Posted on the main queue when a voice call starts taking the session, after `isVoiceActive` is
    /// set. A running dictation stops synchronously in its observer, so the call never configures the
    /// session under it.
    @objc public static let voiceWillStartNotification = Notification.Name("StreamAgentsAudioWillStart")

    private static let lock = NSLock()
    private static var voiceActive = false

    @objc public static var isVoiceActive: Bool {
        lock.lock()
        defer { lock.unlock() }
        return voiceActive
    }

    static func setVoiceActive(_ active: Bool) {
        lock.lock()
        voiceActive = active
        lock.unlock()
    }
}

/// The native audio module behind voice on `@stream-io/stream-agents/voice`
/// (`NativeStreamAgentsAudio.ts`): it holds the audio session while a call is live, routes the
/// call's audio, and reports the device for the SFU. `StreamAgentsAudio.mm` is its TurboModule.
///
/// The session work needs react-native-webrtc's `RTCAudioSession` and audio device module, so it
/// lives in `StreamAgentsAudioSession` and is only compiled where that pod is linked. Without it,
/// `start` rejects and the device details still work.
@objc(StreamAgentsAudioModule)
public final class StreamAgentsAudioModule: NSObject {

    /// Sends an event to JS: `audioRouteChange`, `audioInterruption`, `thermalStateChange` or
    /// `powerModeChange`. Set by `StreamAgentsAudio.mm`, which drops events while JS has no listener.
    @objc public var emitEvent: ((String, [String: Any]) -> Void)?

    /// Resolves react-native-webrtc's `WebRTCModule` through the TurboModule's module registry. The
    /// registry is set after `init`, so it is resolved lazily.
    @objc public var webRTCModuleProvider: (() -> Any?)?

    #if canImport(stream_react_native_webrtc)
    private lazy var session: StreamAgentsAudioSession = {
        let session = StreamAgentsAudioSession()
        session.webRTCModuleProvider = { [weak self] in self?.webRTCModuleProvider?() }
        session.emitEvent = { [weak self] name, body in self?.emitEvent?(name, body) }
        return session
    }()
    #endif

    private var hasDeviceStateObservers = false

    /// Called from `RCTInitializing.initialize`, only on the instance React Native wires to JS: the
    /// generated module providers may create throwaway instances that are never initialized.
    @objc public func initialize() {
        #if canImport(stream_react_native_webrtc)
        session.initialize()
        #endif
    }

    @objc public func invalidate() {
        stopObservingDeviceState()
        #if canImport(stream_react_native_webrtc)
        session.invalidate()
        #endif
    }

    // MARK: - Session

    @objc(startWithRoute:resolve:reject:)
    public func start(
        route: String?,
        resolve: @escaping () -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        #if canImport(stream_react_native_webrtc)
        session.start(defaultRoute: route == "earpiece" ? .earpiece : .speaker, resolve: resolve, reject: reject)
        #else
        reject(
            "unavailable",
            "Voice needs @stream-io/react-native-webrtc-audio-only or @stream-io/react-native-webrtc, which this app was built without.",
            nil
        )
        #endif
    }

    @objc(stopWithResolve:)
    public func stop(resolve: @escaping () -> Void) {
        #if canImport(stream_react_native_webrtc)
        session.stop(resolve: resolve)
        #else
        resolve()
        #endif
    }

    @objc public func isActive() -> Bool {
        StreamAgentsAudioSessionOwnership.isVoiceActive
    }

    @objc public func setSpeakerOn(_ on: Bool) {
        #if canImport(stream_react_native_webrtc)
        session.setSpeakerOn(on)
        #endif
    }

    @objc public func currentRoute() -> String {
        Self.route(of: AVAudioSession.sharedInstance().currentRoute)
    }

    /// Where a route is heard, by its first output.
    static func route(of description: AVAudioSessionRouteDescription) -> String {
        switch description.outputs.first?.portType {
        case .builtInReceiver?:
            return "earpiece"
        case .headphones?, .headsetMic?, .usbAudio?, .lineOut?:
            return "headset"
        case .bluetoothA2DP?, .bluetoothHFP?, .bluetoothLE?, .carAudio?:
            return "bluetooth"
        default:
            // The built-in speaker, and outputs a person hears around them (AirPlay, HDMI).
            return "speaker"
        }
    }

    // MARK: - Device

    /// The device for the SFU's `ClientDetails`.
    @objc public func deviceDetails() -> [String: Any] {
        [
            "osName": "ios",
            "osVersion": UIDevice.current.systemVersion,
            "architecture": Self.architecture,
            "deviceName": Self.modelIdentifier,
            "deviceVersion": "",
        ]
    }

    @objc public func deviceState() -> [String: Any] {
        [
            "thermalState": Self.thermalStateName(ProcessInfo.processInfo.thermalState),
            "isLowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled,
        ]
    }

    /// Thermal and power changes are observed while JS listens to the module.
    @objc public func startObservingDeviceState() {
        guard !hasDeviceStateObservers else { return }
        hasDeviceStateObservers = true
        let center = NotificationCenter.default
        center.addObserver(
            self,
            selector: #selector(thermalStateDidChange),
            name: ProcessInfo.thermalStateDidChangeNotification,
            object: nil
        )
        center.addObserver(
            self,
            selector: #selector(powerStateDidChange),
            name: .NSProcessInfoPowerStateDidChange,
            object: nil
        )
    }

    @objc public func stopObservingDeviceState() {
        guard hasDeviceStateObservers else { return }
        hasDeviceStateObservers = false
        let center = NotificationCenter.default
        center.removeObserver(self, name: ProcessInfo.thermalStateDidChangeNotification, object: nil)
        center.removeObserver(self, name: .NSProcessInfoPowerStateDidChange, object: nil)
    }

    @objc private func thermalStateDidChange() {
        emitEvent?("thermalStateChange", ["thermalState": Self.thermalStateName(ProcessInfo.processInfo.thermalState)])
    }

    @objc private func powerStateDidChange() {
        emitEvent?("powerModeChange", ["isLowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled])
    }

    /// The thermal state by its name in the SFU's `AppleThermalState`, as stream-video-js reports it.
    static func thermalStateName(_ state: ProcessInfo.ThermalState) -> String {
        switch state {
        case .nominal: return "NOMINAL"
        case .fair: return "FAIR"
        case .serious: return "SERIOUS"
        case .critical: return "CRITICAL"
        @unknown default: return "UNSPECIFIED"
        }
    }

    private static var architecture: String {
        #if arch(arm64)
        return "arm64"
        #elseif arch(x86_64)
        return "x86_64"
        #else
        return ""
        #endif
    }

    /// Such as `iPhone16,1`. On the simulator, the identifier of the simulated device.
    private static let modelIdentifier: String = {
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
            return simulated
        }
        var systemInfo = utsname()
        uname(&systemInfo)
        return withUnsafeBytes(of: &systemInfo.machine) { buffer in
            String(decoding: buffer.prefix { $0 != 0 }, as: UTF8.self)
        }
    }()
}
