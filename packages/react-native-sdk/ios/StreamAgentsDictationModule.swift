import Foundation
import Speech
import AVFoundation
#if canImport(StreamAgentsNativeInterfaces)
import StreamAgentsNativeInterfaces
#endif

@objc(StreamAgentsDictationModule)
public class StreamAgentsDictationModule: NSObject {

    // -------------------------------------------------------------------------
    // Constants
    // -------------------------------------------------------------------------

    /**
     * The logical module name exposed to JS.
     *
     * This must stay in sync with the TurboModule spec name so that
     * `NativeStreamAgentsDictation` (JS) binds to this native implementation.
     */
    static let NAME = "NativeStreamAgentsDictation"

    // High-level dictation state labels. These are emitted to JS via
    // the `state` field as part of a `type: "state"` event payload.
    private let STATE_IDLE      = "idle"
    private let STATE_STARTING  = "starting"
    private let STATE_LISTENING = "listening"
    private let STATE_STOPPING  = "stopping"

    // Error codes used in `type: "error"` events.
    private let ERROR_NO_PERMISSION = "NO_PERMISSION"
    private let ERROR_NOT_AVAILABLE = "NOT_AVAILABLE"
    private let ERROR_INTERNAL      = "INTERNAL_ERROR"
    // Refused because a voice call holds the audio session (D9). Lowercase, as the AgentsAudio spec
    // (`NativeStreamAgentsAudio.ts`) names it.
    private let ERROR_VOICE_ACTIVE  = "voice-active"

    /// Default maximum allowed silence (in milliseconds) before auto-stopping.
    private let DEFAULT_SILENCE_TIMEOUT_MS: Double = 2500.0

    // -------------------------------------------------------------------------
    // Internal state
    // -------------------------------------------------------------------------

    // AVFoundation/SpeechKit primitives driving the recognition session.
    private let audioEngine = AVAudioEngine()
    private var speechRecognizer: SFSpeechRecognizer?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?

    // Runtime configuration and state of the current dictation session.
    // Transitions run on the main queue. Only the synchronous isRecording() bridge method
    // can read this value from another queue.
    private let listeningLock = NSLock()
    private var listening = false
    private var isListening: Bool {
        get {
            listeningLock.lock()
            defer { listeningLock.unlock() }
            return listening
        }
        set {
            listeningLock.lock()
            listening = newValue
            listeningLock.unlock()
        }
    }
    private var attemptId = ""
    private var interimResultsEnabled: Bool = true
    private var currentLocale: Locale = .current
    private var silenceTimeoutMs: Double = 2500.0
    private var lastSpeechTimeMs: Double = 0.0

    // Timer used for the simple silence monitor.
    private var silenceTimer: Timer?

    // When the microphone level was last emitted, read and written only on the audio tap's thread.
    private var lastLevelTime: TimeInterval = 0
    // The audio session as dictation found it, restored once dictation ends. Its `.record`
    // category mutes all playback, so leaving it in place would silence the app.
    private var savedAudioSession: (
        category: AVAudioSession.Category,
        mode: AVAudioSession.Mode,
        options: AVAudioSession.CategoryOptions
    )?
    // The loudness, in dBFS, that maps to a level of 0 and of 1.
    private let LEVEL_FLOOR_DB: Float = -60
    private let LEVEL_CEILING_DB: Float = -35

    // Set while the permission prompts of the first `start()` are on screen. `stop()` and
    // `cancel()` clear it, which abandons that start.
    private var pendingPermission: UUID?

    // Observes a voice call taking the audio session (see `cancelForVoiceCall()`).
    private var voiceWillStartObserver: NSObjectProtocol?

    // -------------------------------------------------------------------------
    // Voice calls (D9)
    // -------------------------------------------------------------------------

    /**
     * A live voice call holds the audio session alone: dictation's `.record` / `.measurement`
     * session would cut off the call's microphone. Dictation is refused while one is live, and a
     * running dictation is cancelled when one starts.
     *
     * The audio module (`StreamAgentsAudioModule.swift`) is compiled independently of dictation, so
     * it is looked up by name: without it, no voice call can be live.
     */
    private static let voiceStartNotification = Notification.Name("StreamAgentsAudioWillStart")

    private static func isVoiceCallActive() -> Bool {
        guard let ownership = NSClassFromString("StreamAgentsAudioSessionOwnership") else {
            return false
        }
        return ((ownership as AnyObject).value(forKey: "isVoiceActive") as? Bool) ?? false
    }

    public override init() {
        super.init()
        // Posted on the main queue by the audio module, which configures the session once `post`
        // returns: the observer runs synchronously (`queue: nil`) and tears dictation down there.
        voiceWillStartObserver = NotificationCenter.default.addObserver(
            forName: Self.voiceStartNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            self?.cancelForVoiceCall()
        }
    }

    deinit {
        if let voiceWillStartObserver {
            NotificationCenter.default.removeObserver(voiceWillStartObserver)
        }
    }

    /**
     * Refuses a start while a voice call is live, and goes back to idle. Returns `true` if it did.
     */
    private func refuseIfVoiceCallActive() -> Bool {
        guard Self.isVoiceCallActive() else { return false }
        emitError(
            ERROR_VOICE_ACTIVE,
            message: "Dictation is not available while a voice call is live."
        )
        emitState(STATE_IDLE)
        return true
    }

    /**
     * Stops dictation at once, on the main queue, because a voice call is taking the audio session:
     * the engine is stopped and the session handed back before this returns. The cancelled
     * request's late error is dropped, as every callback of a request that is no longer current is.
     */
    private func cancelForVoiceCall() {
        _ = abandonPendingStart()
        guard isListening || recognitionTask != nil || audioEngine.isRunning else { return }
        recognitionTask?.cancel()
        finishRecognitionSession()
    }

    // -------------------------------------------------------------------------
    // Event emitter plumbing
    // -------------------------------------------------------------------------

    /**
     * Event sink provided by the Obj-C TurboModule wrapper.
     *
     * The Obj-C class sets this to itself and forwards
     * calls into the codegen-generated `emitOn<name>`
     * helpers, which in turn send events to JS.
     */
    @objc public weak var eventSink: StreamAgentsDictationEventSink?

    /**
     * Convenience entry point wired from Obj-C if needed.
     *
     * This signature exists so Objective-C can call
     * `[_impl startWithOptions:options eventEmitter:self]` without having
     * to construct Swift-specific types. Internally it just forwards to
     * the primary `start(_:)` implementation.
     */
    @objc(startWithOptions:eventEmitter:)
    public func startWithOptions(_ options: [AnyHashable: Any]?, eventEmitter: NSObject) {
        start(options.map { $0 as NSDictionary })
    }

    // -------------------------------------------------------------------------
    // NativeStreamAgentsDictationSpec API
    // -------------------------------------------------------------------------

    /**
     * Starts a new dictation session with the given options.
     *
     * - No-ops if a session is already active
     * - Validates microphone + speech recognition permissions
     * - On success, configures and starts `AVAudioEngine` + `SFSpeechRecognizer`
     *   and arms a basic silence monitor
     *
     * Expected `options` keys (all optional):
     *
     * - `interimResults` (`Bool`, default `true`):
     *      Whether to emit partial / interim results while the user is speaking.
     *
     * - `language` (`String`, BCP-47 tag):
     *      Locale identifier (e.g. `"en-US"`). Falls back to `Locale.current`
     *      if omitted or blank.
     *
     * - `silenceTimeoutMs` (`Double`):
     *      Maximum allowed silence, in milliseconds, before auto-stopping.
     *      Falls back to `DEFAULT_SILENCE_TIMEOUT_MS` if missing or invalid.
     */
    @objc
    public func start(_ options: NSDictionary?) {
        DispatchQueue.main.async {
            self.begin(options)
        }
    }

    private func begin(_ options: NSDictionary?) {
        guard !isListening, pendingPermission == nil else { return }
        attemptId = options?["attemptId"] as? String ?? ""
        emitState(STATE_STARTING)
        if refuseIfVoiceCallActive() {
            return
        }
        if isAudioPermissionDenied() {
            emitError(
                ERROR_NO_PERMISSION,
                message: "Microphone or speech recognition permission not granted."
            )
            return
        }

        // Runtime configuration derived from options.
        interimResultsEnabled = (options?["interimResults"] as? Bool) ?? true

        if let languageTag = options?["language"] as? String,
           !languageTag.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            currentLocale = Locale(identifier: languageTag)
        } else {
            currentLocale = .current
        }

        if let silenceOpt = options?["silenceTimeoutMs"] as? Double, silenceOpt > 0 {
            silenceTimeoutMs = silenceOpt
        } else {
            silenceTimeoutMs = DEFAULT_SILENCE_TIMEOUT_MS
        }

        // Permissions: on first use, wait for the user to answer the prompts before starting.
        // Starting right away would race the prompts and fail.
        if !hasAudioPermission() {
            let attempt = UUID()
            pendingPermission = attempt
            requestPermissions(for: attempt) { [weak self] granted in
                guard let self = self, self.pendingPermission == attempt else { return }
                self.pendingPermission = nil

                if !granted {
                    self.emitError(
                        self.ERROR_NO_PERMISSION,
                        message: "Microphone or speech recognition permission not granted."
                    )
                    self.emitState(self.STATE_IDLE)
                    return
                }
                self.startSession()
            }
            return
        }

        startSession()
    }

    /**
     * Checks availability and starts the audio engine and recognition task. Called once the
     * permissions are granted.
     */
    private func startSession() {
        // Availability
        guard let recognizer = SFSpeechRecognizer(locale: currentLocale), recognizer.isAvailable else {
            emitError(
                ERROR_NOT_AVAILABLE,
                message: "Speech recognition is not available for this locale or on this device."
            )
            emitState(STATE_IDLE)
            return
        }

        speechRecognizer = recognizer

        // A voice call may have started while the permission prompts were up.
        if refuseIfVoiceCallActive() {
            return
        }
        do {
            try setupAudioSession()
            try startRecognition()
        } catch {
            emitError(ERROR_INTERNAL, message: "Failed to start recognition: \(error.localizedDescription)")
            finishRecognitionSession()
        }
    }

    /**
     * Requests a graceful stop of the current dictation session.
     *
     * - No-ops if we are not currently listening
     * - Calls `endAudio()` on the recognition request, allowing
     *   `SFSpeechRecognizer` to deliver final results before terminating
     *
     * Final state transitions are handled via the recognition task callback
     * (`finishRecognitionSession()` or the error branch).
     */
    @objc
    public func stop() {
        DispatchQueue.main.async {
            guard !self.abandonPendingStart(), self.isListening else { return }
            self.emitState(self.STATE_STOPPING)
            self.stopSilenceMonitor()
            self.recognitionRequest?.endAudio()
        }
    }

    /// Aborts the current request without delivering any more results.
    @objc
    public func cancel() {
        DispatchQueue.main.async {
            guard !self.abandonPendingStart(), self.isListening else { return }
            self.recognitionTask?.cancel()
            self.finishRecognitionSession()
        }
    }

    /**
     * Synchronously reports whether a dictation session is currently active.
     *
     * This is exposed to JS as a sync method so callers can quickly check
     * recording state without waiting on an event.
     */
    @objc
    public func isRecording() -> Bool {
        return isListening
    }

    // -------------------------------------------------------------------------
    // Internal setup / teardown
    // -------------------------------------------------------------------------

    /**
     * Configures the shared `AVAudioSession` for recording.
     *
     * - Uses `.record` category and `.measurement` mode for best recognition
     *   quality.
     * - Ducks other audio and notifies other sessions on deactivation.
     * - Remembers the session's previous configuration for `restoreAudioSession()`.
     *
     * Throws if the session cannot be configured or activated.
     */
    private func setupAudioSession() throws {
        let session = AVAudioSession.sharedInstance()
        if savedAudioSession == nil {
            savedAudioSession = (session.category, session.mode, session.categoryOptions)
        }
        try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
    }

    /**
     * Gives the audio session back as dictation found it: deactivates it, so audio that was ducked
     * resumes, and restores its category, mode and options, so the app can play sound again.
     *
     * Failures are ignored: deactivation fails while other audio in the app is still running, and
     * restoring the category is still worth trying then.
     */
    private func restoreAudioSession() {
        guard let saved = savedAudioSession else { return }
        savedAudioSession = nil
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        try? session.setCategory(saved.category, mode: saved.mode, options: saved.options)
    }

    /**
     * Starts a fresh `SFSpeechRecognitionTask` and connects it to `AVAudioEngine`.
     *
     * Responsibilities:
     * - Cleans up any previous recognition task
     * - Creates a new `SFSpeechAudioBufferRecognitionRequest`
     * - Installs an input node tap to feed audio buffers into the request
     *
     * The recognition task callback:
     * - Emits interim and final transcripts via `emitResult(...)`
     * - Advances the silence timer on non-empty results
     * - On final results, calls `finishRecognitionSession()`
     * - On error, emits an error event, resets state, and tears down the
     *   engine / task
     */
    private func startRecognition() throws {
        // Clean up any previous task
        recognitionTask?.cancel()
        recognitionTask = nil

        let request = SFSpeechAudioBufferRecognitionRequest()
        // Always requested: partial results also drive the silence monitor. They are only
        // forwarded to JS when `interimResults` is enabled.
        request.shouldReportPartialResults = true
        recognitionRequest = request

        let inputNode = audioEngine.inputNode
        let recordingFormat = inputNode.outputFormat(forBus: 0)

        inputNode.removeTap(onBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: recordingFormat) {
            [weak self] (buffer, _) in
            request.append(buffer)
            self?.measureLevel(buffer, for: request)
        }

        audioEngine.prepare()
        try audioEngine.start()

        lastSpeechTimeMs = currentTimeMs()
        isListening = true
        emitState(STATE_LISTENING)

        startSilenceMonitor()

        // Speech delivers callbacks on the recognizer's queue. Keep it on the same main
        // queue as start, stop and cancel, and ignore any callback from a previous request.
        speechRecognizer?.queue = OperationQueue.main
        recognitionTask = speechRecognizer?.recognitionTask(with: request) { [weak self] result, error in
            guard let self = self, self.recognitionRequest === request else { return }

            if let result = result {
                let text = result.bestTranscription.formattedString
                if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    self.lastSpeechTimeMs = self.currentTimeMs()
                    if result.isFinal || self.interimResultsEnabled {
                        self.emitResult(text: text, isFinal: result.isFinal)
                    }
                }

                if result.isFinal {
                    self.finishRecognitionSession()
                    return
                }
            }

            if let error = error {
                self.emitError(
                    self.ERROR_INTERNAL,
                    message: "Speech recognizer error: \(error.localizedDescription)"
                )
                self.finishRecognitionSession()
            }
        }
    }

    /**
     * Handles the normal end-of-session flow after a final recognition result.
     *
     * - Stops the silence monitor
     * - Marks `isListening = false`
     * - Emits `STATE_IDLE`
     * - Stops the audio engine and clears recognition objects
     */
    private func finishRecognitionSession() {
        stopSilenceMonitor()
        isListening = false
        emitState(STATE_IDLE)
        stopAudioEngine()
        recognitionTask = nil
        recognitionRequest = nil
    }

    /**
     * Abandons a `start()` that is still waiting for the permission prompts, so the session does
     * not begin once they are answered. Returns `true` if there was one.
     */
    private func abandonPendingStart() -> Bool {
        guard pendingPermission != nil else { return false }
        pendingPermission = nil
        emitState(STATE_IDLE)
        return true
    }

    /**
     * Stops the audio engine, removes any installed tap on the input node and gives the audio
     * session back.
     */
    private func stopAudioEngine() {
        if audioEngine.isRunning {
            audioEngine.stop()
        }
        if recognitionRequest != nil {
            audioEngine.inputNode.removeTap(onBus: 0)
        }
        restoreAudioSession()
    }

    // -------------------------------------------------------------------------
    // Permissions / silence monitor
    // -------------------------------------------------------------------------

    /**
     * Returns `true` if both microphone and speech recognition permissions
     * are already granted.
     *
     * This is a simple synchronous check used before starting recognition.
     */
    private func hasAudioPermission() -> Bool {
        let micAllowed = AVAudioSession.sharedInstance().recordPermission == .granted
        let speechAllowed = SFSpeechRecognizer.authorizationStatus() == .authorized
        return micAllowed && speechAllowed
    }

    /**
     * Returns `true` if the person has already refused the microphone or speech recognition, or
     * either is restricted, so asking again would not show a prompt.
     */
    private func isAudioPermissionDenied() -> Bool {
        let micDenied = AVAudioSession.sharedInstance().recordPermission == .denied
        let speechStatus = SFSpeechRecognizer.authorizationStatus()
        return micDenied || speechStatus == .denied || speechStatus == .restricted
    }

    /**
     * Requests microphone + speech recognition permissions.
     *
     * The completion handler is invoked on the main thread with `true`
     * only if both:
     * - `AVAudioSession` record permission is granted
     * - `SFSpeechRecognizer` authorization status is `.authorized`
     */
    private func requestPermissions(for attempt: UUID, completion: @escaping (Bool) -> Void) {
        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] micGranted in
            DispatchQueue.main.async {
                // Don't present a second prompt if the composer has gone away.
                guard self?.pendingPermission == attempt else { return }
                guard micGranted else {
                    completion(false)
                    return
                }
                SFSpeechRecognizer.requestAuthorization { status in
                    DispatchQueue.main.async {
                        completion(status == .authorized)
                    }
                }
            }
        }
    }

    /**
     * Starts (or restarts) a rudimentary silence monitor.
     *
     * Periodically checks the time since the last speech activity and if the
     * elapsed time exceeds `silenceTimeoutMs` while still listening, calls `stop()`.
     *
     * The timer runs on the main run loop in `.common` mode so that it continues
     * to fire during typical UI interactions.
     */
    private func startSilenceMonitor() {
        stopSilenceMonitor()

        guard silenceTimeoutMs > 0 else { return }

        silenceTimer = Timer.scheduledTimer(withTimeInterval: 0.3, repeats: true) { [weak self] _ in
            guard let self = self, self.isListening else { return }

            let elapsed = self.currentTimeMs() - self.lastSpeechTimeMs
            if elapsed >= self.silenceTimeoutMs {
                self.stop()
            }
        }
        if let timer = silenceTimer {
            RunLoop.main.add(timer, forMode: .common)
        }
    }

    /**
     * Stops the silence monitor by invalidating any pending timer.
     */
    private func stopSilenceMonitor() {
        silenceTimer?.invalidate()
        silenceTimer = nil
    }

    /**
     * Returns the current wall-clock time in milliseconds.
     *
     * Used to track the last time non-empty speech was observed so that the
     * silence monitor can auto-stop idle sessions.
     */
    private func currentTimeMs() -> Double {
        return Date().timeIntervalSince1970 * 1000.0
    }

    // -------------------------------------------------------------------------
    // Event helpers
    // -------------------------------------------------------------------------

    /**
     * Emits a dictation result event to JS.
     *
     * Payload fields:
     * - `text` (`String`): recognized transcript
     * - `isFinal` (`Bool`): `true` for final results, `false` for interim
     */
    private func emitResult(text: String, isFinal: Bool) {
        let payload: [String: Any] = [
            "attemptId": attemptId,
            "text": text,
            "isFinal": isFinal
        ]
        eventSink?.emitOnResult(payload)
    }

    /**
     * Emits a state change event to JS.
     *
     * Payload fields:
     * - `state` (`String`): one of `"idle"`, `"starting"`, `"listening"`, `"stopping"`
     */
    private func emitState(_ state: String) {
        let payload: [String: Any] = [
            "attemptId": attemptId,
            "state": state
        ]
        eventSink?.emitOnState(payload)
    }

    /**
     * Emits the microphone's level to JS for the voice visualizations, from 0 to 1, about 30 times
     * a second at most. Called on the audio tap's thread.
     *
     * The level is the buffer's loudness in dBFS mapped onto 0 to 1. The session records in
     * `.measurement` mode, which turns off the input's gain processing, so speech arrives quiet:
     * about -52 to -44 dBFS at a normal distance on an iPhone. A quiet room (about -60 dBFS) reads
     * 0 and loud speech close to the phone (about -35 dBFS) reads 1, so talking lands around the
     * middle.
     */
    private func measureLevel(_ buffer: AVAudioPCMBuffer, for request: SFSpeechAudioBufferRecognitionRequest) {
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastLevelTime >= 1.0 / 30.0,
              let samples = buffer.floatChannelData?[0],
              buffer.frameLength > 0 else { return }
        lastLevelTime = now
        let count = Int(buffer.frameLength)
        var sum: Float = 0
        for i in 0..<count {
            sum += samples[i] * samples[i]
        }
        let rms = sqrt(sum / Float(count))
        let decibels = 20 * log10(max(rms, 1e-7))
        let level = min(max((decibels - LEVEL_FLOOR_DB) / (LEVEL_CEILING_DB - LEVEL_FLOOR_DB), 0), 1)
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.recognitionRequest === request else { return }
            self.eventSink?.emitOnLevel(["attemptId": self.attemptId, "level": level])
        }
    }

    /**
     * Emits a generic error event to JS with a code and message.
     *
     * Payload fields:
     * - `code` (`String`): internal error code (e.g. `NO_PERMISSION`, `NOT_AVAILABLE`)
     * - `message` (`String`): human-readable description for logging / debugging
     */
    private func emitError(_ code: String, message: String) {
        let payload: [String: Any] = [
            "attemptId": attemptId,
            "code": code,
            "message": message
        ]
        eventSink?.emitOnError(payload)
    }
}

extension StreamAgentsDictationModule: StreamAgentsDictationModuleAPI {}
