#if canImport(stream_react_native_webrtc)
import AVFoundation
import Foundation
import UIKit
import os
import stream_react_native_webrtc
#if canImport(StreamWebRTCAudioOnly)
import StreamWebRTCAudioOnly
#else
import WebRTC
#endif

/// Where a call is heard while nothing is plugged in.
enum StreamAgentsAudioDefaultRoute {
    case speaker
    case earpiece
}

/// The audio session of a voice call, on react-native-webrtc's `RTCAudioSession` and audio device
/// module (ADM). A trimmed port of Stream Video's `StreamInCallManagerImpl`, without CallKit, the
/// listener role, stereo or the device picker.
///
/// - **One activation, from `start` to `stop`.** `start` configures the session
///   (`.playAndRecord` / `.voiceChat`, Bluetooth HFP, `.defaultToSpeaker` for the speaker) and
///   activates it once; `stop` releases that activation, which deactivates with
///   `.notifyOthersOnDeactivation`. The activation is not tied to the audio engine: a rejoin rebuilds
///   the peer connections and may rebuild the engine, which then starts against the same active
///   session.
/// - **The engine never starts against an inactive session.** A call factory's ADM is born gated
///   (`didCreateModule` hook); `start` gates a live ADM, activates, then opens the gate, and WebRTC
///   replays the playout and recording it was asked for meanwhile.
/// - **WebRTC sees our configuration.** It is set as WebRTC's default (`setWebRTC`), which WebRTC
///   applies when it reconfigures the session itself, and the `willEnable` hook re-applies it on every
///   engine enable.
/// - **Interruptions:** WebRTC stops the engine when one begins and restarts it when it ends, after
///   re-activating the session once. When that re-activation failed, it is repaired here, on the
///   interruption's end and when the app becomes active again.
///
/// Threading: the state is owned by `queue`. The engine hooks run on WebRTC's worker thread and read
/// the inputs they need under `inputsLock`. ADM calls hop to the worker thread, so they are never made
/// inside `AudioSessionLock.run` or from a hook.
final class StreamAgentsAudioSession {

    var emitEvent: ((String, [String: Any]) -> Void)?
    var webRTCModuleProvider: (() -> Any?)?

    private let queue = DispatchQueue(label: "io.getstream.agents.audioSession")

    /// What the engine hooks read on WebRTC's worker thread. Written on `queue`.
    private struct Inputs {
        var defaultRoute: StreamAgentsAudioDefaultRoute = .speaker
        /// `setSpeakerOn`: `true` forces the speaker, `false` the earpiece (or a connected headset or
        /// Bluetooth), `nil` follows `defaultRoute`. Re-applied on every engine enable, since iOS drops
        /// an output override when the session is reconfigured.
        var speakerOn: Bool?
        /// From the moment `start` opens the engine gate until `stop`. The `willEnable` hook does
        /// nothing outside it.
        var isStarted = false
        /// Once `start` activated the session: a call factory created then is not gated.
        var isSessionActivated = false
    }
    private let inputsLock = NSLock()
    private var inputs = Inputs()

    /// Whether we hold an `RTCAudioSession` activation (they are counted). Read and written only
    /// inside `AudioSessionLock.run`.
    private var weActivatedSession = false

    /// `start` calls waiting for the start in progress, which `stop` can cancel.
    private var pendingStarts: [(resolve: () -> Void, reject: (String, String, Error?) -> Void)] = []
    /// Bumped by `stop`, so a start that was cancelled while it waited does not take the session.
    private var startGeneration = 0
    private var isStarting = false

    private var engineHooksToken: NSObject?
    private var observers: [NSObjectProtocol] = []
    private var lastEmittedRoute: String?

    private static let logger = Logger(subsystem: "io.getstream.agents", category: "StreamAgentsAudio")

    // MARK: - Lifecycle

    func initialize() {
        guard engineHooksToken == nil else { return }
        // Process-wide: applies to every ADM, since the ADM is rebuilt per call factory.
        engineHooksToken = AudioDeviceModule.addEngineHooks(
            willEnable: { [weak self] isPlayoutEnabled, isRecordingEnabled in
                self?.engineWillEnable(isPlayoutEnabled: isPlayoutEnabled, isRecordingEnabled: isRecordingEnabled) ?? 0
            },
            didDisable: nil,
            didCreateModule: { [weak self] adm in
                self?.moduleCreated(adm)
            }
        )
    }

    func invalidate() {
        if let engineHooksToken {
            AudioDeviceModule.removeEngineHooks(engineHooksToken)
            self.engineHooksToken = nil
        }
        stop(resolve: {})
    }

    // MARK: - Start and stop

    func start(
        defaultRoute: StreamAgentsAudioDefaultRoute,
        resolve: @escaping () -> Void,
        reject: @escaping (String, String, Error?) -> Void
    ) {
        queue.async { [self] in
            if readInputs().isStarted {
                resolve()
                return
            }
            pendingStarts.append((resolve, reject))
            if isStarting {
                return
            }
            isStarting = true
            let generation = startGeneration
            updateInputs {
                $0.defaultRoute = defaultRoute
            }
            // Dictation is refused from here on, and a running one is stopped on the main queue
            // before the session is configured: its observer tears it down synchronously, so once
            // `post` returns, it has handed the session back.
            StreamAgentsAudioSessionOwnership.setVoiceActive(true)
            DispatchQueue.main.async { [self] in
                NotificationCenter.default.post(
                    name: StreamAgentsAudioSessionOwnership.voiceWillStartNotification,
                    object: nil
                )
                queue.async { [self] in
                    takeSession(generation: generation)
                }
            }
        }
    }

    /// On `queue`: gate the engine, configure and activate the session, open the gate.
    private func takeSession(generation: Int) {
        guard generation == startGeneration, isStarting else {
            // `stop` came first and has already answered the waiting starts.
            return
        }
        isStarting = false
        let adm = currentAudioDeviceModule()
        // A no-op on a call factory's ADM, which is born gated. Otherwise stops a running engine, so it
        // is rebuilt once the session is active.
        _ = adm?.setEngineAvailability(.none)

        let inputs = readInputs()
        do {
            try AudioSessionLock.run { session in
                let configuration = Self.configuration(inputs)
                RTCAudioSessionConfiguration.setWebRTC(configuration)
                try session.setConfiguration(configuration)
                try activateSessionIfNeeded(session)
                try applySpeakerOverride(inputs.speakerOn)
            }
        } catch {
            log("start failed: \(String(describing: error))")
            // Leave the ADM as it was found: the call does not go ahead.
            _ = adm?.setEngineAvailability(.default)
            deactivateSessionIfNeeded()
            StreamAgentsAudioSessionOwnership.setVoiceActive(false)
            let waiting = pendingStarts
            pendingStarts = []
            let nsError = error as NSError
            for start in waiting {
                // The code is the AVAudioSession status, such as 561017449 ('!int') while another
                // app's audio, a phone call, holds the hardware.
                start.reject(
                    "audio-session",
                    "The audio session could not be activated (\(nsError.code)): \(nsError.localizedDescription)",
                    error
                )
            }
            return
        }

        // Before the gate opens: the replayed enable runs the willEnable hook, which acts only once
        // the call is started.
        updateInputs {
            $0.isStarted = true
            $0.isSessionActivated = true
        }
        _ = adm?.setEngineAvailability(.default)
        log("started: route=\(inputs.defaultRoute)")

        let route = StreamAgentsAudioModule.route(of: AVAudioSession.sharedInstance().currentRoute)
        lastEmittedRoute = route
        DispatchQueue.main.async { [self] in
            UIApplication.shared.isIdleTimerDisabled = true
            addObservers()
            updateProximityMonitoring(route: route)
        }

        let waiting = pendingStarts
        pendingStarts = []
        waiting.forEach { $0.resolve() }
    }

    func stop(resolve: @escaping () -> Void) {
        queue.async { [self] in
            startGeneration += 1
            let cancelled = pendingStarts
            pendingStarts = []
            isStarting = false
            for start in cancelled {
                start.reject("stopped", "The voice call was stopped before its audio session started.", nil)
            }

            if readInputs().isStarted {
                // Outside the lock: ADM calls hop to the worker thread. reset() stops and releases the
                // engine and re-opens its gate, so it is never left gated.
                currentAudioDeviceModule()?.reset()
                AudioSessionLock.run { session in
                    do {
                        try session.overrideOutputAudioPort(.none)
                        try AVAudioSession.sharedInstance().setPreferredInput(nil)
                    } catch {
                        log("stop: clearing the route failed: \(String(describing: error))")
                    }
                }
            }
            // After the engine has stopped. The only place our activation is released.
            deactivateSessionIfNeeded()
            updateInputs {
                $0 = Inputs()
            }
            lastEmittedRoute = nil
            StreamAgentsAudioSessionOwnership.setVoiceActive(false)
            DispatchQueue.main.async { [self] in
                removeObservers()
                setProximityMonitoringEnabled(false)
                UIApplication.shared.isIdleTimerDisabled = false
            }
            resolve()
        }
    }

    // MARK: - Routing

    func setSpeakerOn(_ on: Bool) {
        queue.async { [self] in
            updateInputs { $0.speakerOn = on }
            let inputs = readInputs()
            guard inputs.isStarted else { return }
            AudioSessionLock.run { session in
                do {
                    // The earpiece needs `.defaultToSpeaker` gone, or the cleared override resolves
                    // back to the speaker.
                    let configuration = Self.configuration(inputs)
                    RTCAudioSessionConfiguration.setWebRTC(configuration)
                    if Self.needsConfiguration(session, configuration) {
                        try session.setConfiguration(configuration)
                    }
                    try applySpeakerOverride(on)
                } catch {
                    log("setSpeakerOn(\(on)) failed: \(String(describing: error))")
                }
            }
        }
    }

    /// Inside `AudioSessionLock.run`. `true` forces the speaker, even over a headset; `false` and `nil`
    /// clear the override, leaving the route to the category and the connected devices.
    private func applySpeakerOverride(_ speakerOn: Bool?) throws {
        let session = RTCAudioSession.sharedInstance()
        if speakerOn == true {
            if let builtInMic = AVAudioSession.sharedInstance().availableInputs?
                .first(where: { $0.portType == .builtInMic }) {
                try session.setPreferredInput(builtInMic)
            }
            try session.overrideOutputAudioPort(.speaker)
        } else {
            try session.overrideOutputAudioPort(.none)
        }
    }

    private static func configuration(_ inputs: Inputs) -> RTCAudioSessionConfiguration {
        #if compiler(>=6.2) // Xcode 26 renamed `.allowBluetooth`.
        let bluetooth: AVAudioSession.CategoryOptions = .allowBluetoothHFP
        #else
        let bluetooth: AVAudioSession.CategoryOptions = .allowBluetooth
        #endif
        let onSpeaker = inputs.speakerOn ?? (inputs.defaultRoute == .speaker)
        // No `.mixWithOthers`: a call interrupts other apps' audio, as a phone call does, and as
        // stream-agents-swift's voice does. Music would otherwise reach the microphone.
        let configuration = RTCAudioSessionConfiguration.webRTC()
        configuration.category = AVAudioSession.Category.playAndRecord.rawValue
        configuration.mode = AVAudioSession.Mode.voiceChat.rawValue
        configuration.categoryOptions = onSpeaker ? [bluetooth, .defaultToSpeaker] : [bluetooth]
        return configuration
    }

    private static func needsConfiguration(_ session: RTCAudioSession, _ configuration: RTCAudioSessionConfiguration) -> Bool {
        session.category != configuration.category
            || session.mode != configuration.mode
            || session.categoryOptions != configuration.categoryOptions
    }

    // MARK: - Engine hooks (WebRTC worker thread)

    /// Runs on every engine enable edge (the replay when `start` opens the gate, voice-processing
    /// retries, the speaker-only fallback). Configuration only: activation belongs to `start`, and
    /// the gate guarantees the session is active by then. Must not touch `queue`, the main queue or
    /// the ADM. A non-zero result fails the enable, so only a configuration error returns one; a
    /// route that can't be re-applied is logged, since WebRTC does not retry a failed enable.
    private func engineWillEnable(isPlayoutEnabled: Bool, isRecordingEnabled: Bool) -> Int {
        let inputs = readInputs()
        guard inputs.isStarted else { return 0 }
        do {
            try AudioSessionLock.run { session in
                let configuration = Self.configuration(inputs)
                if Self.needsConfiguration(session, configuration) {
                    try session.setConfiguration(configuration)
                }
                if inputs.speakerOn == true {
                    do {
                        try applySpeakerOverride(true)
                    } catch {
                        log("engineWillEnable: re-applying the speaker failed: \(String(describing: error))")
                    }
                }
            }
            return 0
        } catch {
            log("engineWillEnable: configuration failed: \(String(describing: error))")
            return -4100
        }
    }

    /// `createCallFactory` built a call ADM (WebRTCModule queue, before any peer connection or track):
    /// gate it until `start` has activated the session. Not done once the session is active, which a
    /// factory created mid-call would otherwise have to wait for.
    private func moduleCreated(_ adm: AudioDeviceModule) {
        guard !readInputs().isSessionActivated else { return }
        let result = adm.setEngineAvailability(.none)
        log("didCreateModule: gated the engine until the session is active (result=\(result))")
    }

    // MARK: - Activation

    /// Inside `AudioSessionLock.run`. Activates unless our activation is in place and the session is
    /// active. An interruption clears `isActive`, and when WebRTC's re-activation on its end fails,
    /// our count is still held: release that count first (no system call while inactive), so the
    /// re-activation doesn't take a second one that `stop` never releases.
    @discardableResult
    private func activateSessionIfNeeded(_ session: RTCAudioSession) throws -> Bool {
        let reactivating = weActivatedSession && !session.isActive
        guard !weActivatedSession || reactivating else { return false }
        if reactivating {
            weActivatedSession = false
            try? session.setActive(false)
        }
        try session.setActive(true)
        weActivatedSession = true
        return true
    }

    /// Releases our activation, if held. `RTCAudioSession` deactivates when its count reaches zero,
    /// with `.notifyOthersOnDeactivation`, so audio we interrupted resumes.
    private func deactivateSessionIfNeeded() {
        AudioSessionLock.run { session in
            guard weActivatedSession else { return }
            // RTCAudioSession decrements its count even when deactivation fails.
            weActivatedSession = false
            do {
                try session.setActive(false)
            } catch {
                log("deactivation failed: \(String(describing: error))")
            }
        }
    }

    /// After an interruption, or when the app is active again: re-activate the session if iOS left
    /// it inactive (WebRTC re-activates once, without retrying), and put a forced speaker back. No
    /// ADM calls: the gate is open and the ADM restarts its engine by itself.
    private func repairSession(trigger: String) {
        queue.async { [self] in
            let inputs = readInputs()
            guard inputs.isStarted else { return }
            do {
                let reactivated = try AudioSessionLock.run { session -> Bool in
                    let reactivated = weActivatedSession && !session.isActive
                        ? try activateSessionIfNeeded(session)
                        : false
                    if inputs.speakerOn == true {
                        try applySpeakerOverride(true)
                    }
                    return reactivated
                }
                if reactivated {
                    log("\(trigger): re-activated the session")
                }
            } catch {
                // Another app may still hold the audio; the next interruption end or return to the
                // app tries again.
                log("\(trigger): repair failed: \(String(describing: error))")
            }
        }
    }

    // MARK: - Notifications

    /// On the main queue, from `start`.
    private func addObservers() {
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: nil) { [weak self] _ in
                self?.routeDidChange()
            },
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] notification in
                self?.interruption(notification)
            },
            center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in
                self?.repairSession(trigger: "didBecomeActive")
            },
        ]
    }

    /// On the main queue, from `stop`.
    private func removeObservers() {
        for observer in observers {
            NotificationCenter.default.removeObserver(observer)
        }
        observers = []
    }

    private func routeDidChange() {
        queue.async { [self] in
            guard readInputs().isStarted else { return }
            let route = StreamAgentsAudioModule.route(of: AVAudioSession.sharedInstance().currentRoute)
            DispatchQueue.main.async { [weak self] in
                self?.updateProximityMonitoring(route: route)
            }
            guard route != lastEmittedRoute else { return }
            lastEmittedRoute = route
            log("route: \(route)")
            emitEvent?("audioRouteChange", ["route": route])
        }
    }

    private func interruption(_ notification: Notification) {
        guard let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
            return
        }
        queue.async { [self] in
            guard readInputs().isStarted else { return }
            switch type {
            case .began:
                log("interruption began")
                emitEvent?("audioInterruption", ["began": true])
            case .ended:
                log("interruption ended")
                emitEvent?("audioInterruption", ["began": false])
                repairSession(trigger: "interruptionEnded")
            @unknown default:
                break
            }
        }
    }

    // MARK: - Screen

    /// On the main queue. The proximity sensor turns the screen off while the call is held to the
    /// ear, so only while it is heard on the earpiece.
    private func updateProximityMonitoring(route: String) {
        setProximityMonitoringEnabled(readInputs().isStarted && route == "earpiece")
    }

    private func setProximityMonitoringEnabled(_ enabled: Bool) {
        if UIDevice.current.isProximityMonitoringEnabled != enabled {
            UIDevice.current.isProximityMonitoringEnabled = enabled
        }
    }

    // MARK: - Helpers

    private func currentAudioDeviceModule() -> AudioDeviceModule? {
        // The live call's ADM, if a factory exists; never builds the default factory.
        (webRTCModuleProvider?() as? WebRTCModule)?.currentAudioDeviceModuleOrNil()
    }

    private func readInputs() -> Inputs {
        inputsLock.lock()
        defer { inputsLock.unlock() }
        return inputs
    }

    private func updateInputs(_ update: (inout Inputs) -> Void) {
        inputsLock.lock()
        defer { inputsLock.unlock() }
        update(&inputs)
    }

    private func log(_ message: String) {
        Self.logger.notice("StreamAgentsAudio: \(message, privacy: .public)")
    }
}

/// The only place this module calls `RTCAudioSession.lockForConfiguration()`, which `RTCAudioSession`
/// requires for configuration, activation and route overrides.
///
/// - Never nest: locking twice on one thread crashes (`RTC_CHECK` on a thread-local flag).
/// - Never call `AudioDeviceModule` APIs inside `body`: they hop to WebRTC's worker thread, where the
///   engine hooks wait for this lock.
enum AudioSessionLock {
    static func run<T>(_ body: (RTCAudioSession) throws -> T) rethrows -> T {
        let session = RTCAudioSession.sharedInstance()
        session.lockForConfiguration()
        defer { session.unlockForConfiguration() }
        return try body(session)
    }
}
#endif
