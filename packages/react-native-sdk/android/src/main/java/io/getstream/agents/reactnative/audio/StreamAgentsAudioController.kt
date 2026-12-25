package io.getstream.agents.reactnative.audio

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.AudioRecordingConfiguration
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.WindowManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.Executor
import kotlin.concurrent.thread

/**
 * The audio of a voice call on `@stream-io/stream-agents/voice` (`NativeStreamAgentsAudio.ts`),
 * without Stream Video: what its `callManager` does for `./video` calls. The
 * `StreamAgentsAudio` TurboModule forwards its calls here.
 *
 * - **A live call holds the audio alone**, from [start] until [stop]: audio focus
 *   (`AUDIOFOCUS_GAIN_TRANSIENT`, voice communication), `MODE_IN_COMMUNICATION`, the route, and the
 *   foreground service of type `microphone` ([StreamAgentsAudioService]), which keeps the
 *   microphone open in the background on Android 14 and later. [stop] stops the service, restores
 *   the mode the app had before and abandons focus, so audio it interrupted resumes.
 * - **Dictation is refused while a call is live** ([StreamAgentsAudioOwnership]), and a running one
 *   is cancelled before the call takes the audio.
 * - **The route:** the speaker by default, as an agent you talk to is used hands-free; a connected
 *   Bluetooth or wired headset wins unless the speaker is forced with [setSpeakerOn]. It is set with
 *   `setCommunicationDevice` on Android 12 and later, and with the speakerphone and Bluetooth SCO
 *   below that.
 * - **No WebRTC classes:** WebRTC records and plays through the mode and the communication device
 *   set here.
 *
 * Every piece of state is owned by the main thread, except while [stop] gives the audio back: Android
 * answers slowly while the microphone closes, so that runs on a thread of its own, and a start or
 * stop that comes meanwhile waits for it.
 */
class StreamAgentsAudioController(
  private val reactContext: ReactApplicationContext,
  private val emitEvent: (eventName: String, payload: WritableMap) -> Unit,
) : LifecycleEventListener {

  private enum class DefaultRoute {
    SPEAKER,
    EARPIECE,
  }

  private val main = Handler(Looper.getMainLooper())
  private val mainExecutor: Executor = ContextCompat.getMainExecutor(reactContext)
  private val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val powerManager = reactContext.getSystemService(Context.POWER_SERVICE) as PowerManager

  // The call.
  @Volatile private var isStarted = false
  private var isStarting = false
  private val pendingStarts = mutableListOf<Promise>()
  /** Bumped by [stop], so a start that was cancelled while it waited for the service gives up. */
  private var startGeneration = 0
  private var serviceTimeout: Runnable? = null
  private var isReleasing = false
  private val afterRelease = ArrayDeque<() -> Unit>()

  // What the call took, so [releaseAudio] gives back exactly that.
  private var focusRequest: Any? = null
  private var hasLegacyFocus = false
  private var previousMode: Int? = null
  @Volatile private var isRouteApplied = false
  private var previousSpeakerphoneOn: Boolean? = null
  private var startedBluetoothSco = false

  // The route.
  private var defaultRoute = DefaultRoute.SPEAKER
  /** `true` forces the speaker, `false` the earpiece (a headset still wins), `null` the default. */
  private var speakerOn: Boolean? = null
  private var lastEmittedRoute: String? = null
  private var isInterrupted = false

  // Observers while a call is live.
  private var deviceCallback: AudioDeviceCallback? = null
  private var recordingCallback: AudioManager.AudioRecordingCallback? = null
  private var communicationDeviceListener: Any? = null
  private var scoReceiver: BroadcastReceiver? = null
  private var proximityWakeLock: PowerManager.WakeLock? = null

  // Observers of the device's state, from initialize to invalidate.
  private var thermalListener: Any? = null
  private var powerSaveReceiver: BroadcastReceiver? = null

  private val focusListener =
    AudioManager.OnAudioFocusChangeListener { change ->
      if (Looper.myLooper() == Looper.getMainLooper()) {
        onFocusChange(change)
      } else {
        main.post { onFocusChange(change) }
      }
    }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /** Called from the owning module's `initialize()`. */
  fun initialize() {
    reactContext.addLifecycleEventListener(this)
    main.post { startObservingDeviceState() }
  }

  /** Called from the owning module's `invalidate()`: the call does not outlive its JS. */
  fun invalidate() {
    reactContext.removeLifecycleEventListener(this)
    main.post { stopObservingDeviceState() }
    stop(null)
  }

  override fun onHostResume() {
    // The activity may have been recreated while the call went on.
    if (isStarted) setKeepScreenOn(true)
  }

  override fun onHostPause() = Unit

  override fun onHostDestroy() = Unit

  // ---------------------------------------------------------------------------
  // Start and stop
  // ---------------------------------------------------------------------------

  fun start(options: ReadableMap?, promise: Promise) {
    val route = if (options?.getStringSafe("route") == "earpiece") DefaultRoute.EARPIECE else DefaultRoute.SPEAKER
    onceReleased {
      if (isStarted) {
        promise.resolve(null)
        return@onceReleased
      }
      pendingStarts += promise
      if (isStarting) return@onceReleased

      if (!StreamAgentsAudioService.isDeclared(reactContext)) {
        rejectPendingStarts(
          ERROR_UNAVAILABLE,
          "Voice needs @stream-io/react-native-webrtc-audio-only or @stream-io/react-native-webrtc, which this app was built without.",
          null,
        )
        return@onceReleased
      }

      isStarting = true
      startGeneration += 1
      val generation = startGeneration
      defaultRoute = route
      speakerOn = null
      // Dictation is refused from here on, and a running one stops synchronously in its listener,
      // before the call takes the audio.
      StreamAgentsAudioOwnership.isVoiceActive = true
      StreamAgentsAudioOwnership.notifyVoiceWillStart()
      takeAudio(generation)
    }
  }

  /** On the main thread: focus, mode and route, then the foreground service. */
  private fun takeAudio(generation: Int) {
    if (!requestFocus()) {
      log("start failed: audio focus refused")
      failStart(
        ERROR_AUDIO_SESSION,
        "The audio focus could not be had: another app, such as a phone call, holds the audio.",
        null,
      )
      return
    }
    previousMode = audioManager.mode
    audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      @Suppress("DEPRECATION")
      previousSpeakerphoneOn = audioManager.isSpeakerphoneOn
    }
    isRouteApplied = true
    applyRoute()

    StreamAgentsAudioService.onStartResult = { error -> onServiceStarted(generation, error) }
    val timeout = Runnable {
      onServiceStarted(generation, IllegalStateException("The foreground service did not start in time."))
    }
    serviceTimeout = timeout
    main.postDelayed(timeout, SERVICE_START_TIMEOUT_MS)
    try {
      // Not `startForegroundService`: the app is in the foreground when a call starts, and a
      // service that fails to go to the foreground can then just stop, without the system's
      // deadline crashing the app.
      reactContext.startService(Intent(reactContext, StreamAgentsAudioService::class.java))
    } catch (t: Throwable) {
      // Such as an IllegalStateException when the app is in the background.
      onServiceStarted(generation, t)
    }
  }

  private fun onServiceStarted(generation: Int, error: Throwable?) {
    if (generation != startGeneration || !isStarting) {
      // `stop` came first and has already answered the waiting starts.
      return
    }
    serviceTimeout?.let { main.removeCallbacks(it) }
    serviceTimeout = null
    StreamAgentsAudioService.onStartResult = null
    if (error != null) {
      log("start failed: foreground service: $error")
      failStart(
        ERROR_FOREGROUND_SERVICE,
        "The microphone's foreground service could not start: ${error.message ?: error.javaClass.simpleName}",
        error,
      )
      return
    }

    isStarting = false
    isStarted = true
    addObservers()
    lastEmittedRoute = currentRoute()
    updateProximityWakeLock()
    setKeepScreenOn(true)
    log("started: route=$lastEmittedRoute")
    val waiting = pendingStarts.toList()
    pendingStarts.clear()
    waiting.forEach { it.resolve(null) }
  }

  /** On the main thread: gives back what the start took and rejects the waiting starts. */
  private fun failStart(code: String, message: String, error: Throwable?) {
    isStarting = false
    serviceTimeout?.let { main.removeCallbacks(it) }
    serviceTimeout = null
    StreamAgentsAudioService.onStartResult = null
    stopService()
    releaseAudio()
    resetCallState()
    rejectPendingStarts(code, message, error)
  }

  /** Hands the audio back. Safe to call when not started. Resolves `promise` when done. */
  fun stop(promise: Promise?) {
    onceReleased {
      startGeneration += 1
      val wasTaking = isStarting || isStarted
      isStarting = false
      serviceTimeout?.let { main.removeCallbacks(it) }
      serviceTimeout = null
      StreamAgentsAudioService.onStartResult = null
      rejectPendingStarts(ERROR_STOPPED, "The voice call was stopped before its audio started.", null)

      if (!wasTaking) {
        resetCallState()
        promise?.resolve(null)
        return@onceReleased
      }
      isStarted = false
      isReleasing = true
      stopService()
      setKeepScreenOn(false)
      thread(name = "StreamAgentsAudioRelease") {
        removeObservers()
        releaseAudio()
        main.post {
          log("stopped")
          resetCallState()
          isReleasing = false
          promise?.resolve(null)
          while (!isReleasing) (afterRelease.removeFirstOrNull() ?: break)()
        }
      }
    }
  }

  /** Runs `action` on the main thread, after the audio of the call before is given back. */
  private fun onceReleased(action: () -> Unit) {
    main.post { if (isReleasing) afterRelease.addLast(action) else action() }
  }

  private fun resetCallState() {
    isStarted = false
    defaultRoute = DefaultRoute.SPEAKER
    speakerOn = null
    lastEmittedRoute = null
    isInterrupted = false
    updateProximityWakeLock()
    StreamAgentsAudioOwnership.isVoiceActive = false
  }

  private fun rejectPendingStarts(code: String, message: String, error: Throwable?) {
    val waiting = pendingStarts.toList()
    pendingStarts.clear()
    waiting.forEach { it.reject(code, message, error) }
  }

  /** Gives back exactly what [takeAudio] took: the route, the mode, then the focus. */
  private fun releaseAudio() {
    if (isRouteApplied) {
      isRouteApplied = false
      clearRoute()
    }
    previousMode?.let { audioManager.mode = it }
    previousMode = null
    abandonFocus()
  }

  private fun stopService() {
    try {
      reactContext.stopService(Intent(reactContext, StreamAgentsAudioService::class.java))
    } catch (t: Throwable) {
      log("stopping the foreground service failed: $t")
    }
  }

  // ---------------------------------------------------------------------------
  // Audio focus
  // ---------------------------------------------------------------------------

  private fun requestFocus(): Boolean {
    val result =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val request =
          AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
              AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
            )
            .setOnAudioFocusChangeListener(focusListener, main)
            .build()
        audioManager.requestAudioFocus(request).also {
          if (it == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) focusRequest = request
        }
      } else {
        @Suppress("DEPRECATION")
        audioManager
          .requestAudioFocus(focusListener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .also { hasLegacyFocus = it == AudioManager.AUDIOFOCUS_REQUEST_GRANTED }
      }
    return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  private fun abandonFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (focusRequest as? AudioFocusRequest)?.let { audioManager.abandonAudioFocusRequest(it) }
      focusRequest = null
    } else if (hasLegacyFocus) {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(focusListener)
      hasLegacyFocus = false
    }
  }

  /**
   * Losing focus for a while, such as to a phone call, is an interruption; ducking, such as under a
   * navigation prompt, is not. When focus comes back, the mode and route are put back, since the
   * phone call may have changed them.
   */
  private fun onFocusChange(change: Int) {
    if (!isStarted) return
    when (change) {
      AudioManager.AUDIOFOCUS_LOSS, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
        if (isInterrupted) return
        isInterrupted = true
        log("interruption began ($change)")
        emitEvent(EVENT_INTERRUPTION, Arguments.createMap().apply { putBoolean("began", true) })
      }
      AudioManager.AUDIOFOCUS_GAIN -> {
        if (!isInterrupted) return
        isInterrupted = false
        log("interruption ended")
        if (audioManager.mode != AudioManager.MODE_IN_COMMUNICATION) {
          audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
        }
        applyRoute()
        emitEvent(EVENT_INTERRUPTION, Arguments.createMap().apply { putBoolean("began", false) })
        emitRouteIfChanged()
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Routing
  // ---------------------------------------------------------------------------

  fun setSpeakerOn(on: Boolean) {
    main.post {
      speakerOn = on
      if (!isRouteApplied || isReleasing) return@post
      applyRoute()
      emitRouteIfChanged()
    }
  }

  /** Where the call is heard: by the communication device while a call is live, else by media. */
  fun currentRoute(): String {
    if (isStarted || isRouteApplied) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        audioManager.communicationDevice?.let { return routeOf(it.type) }
      } else {
        @Suppress("DEPRECATION")
        return when {
          audioManager.isBluetoothScoOn -> ROUTE_BLUETOOTH
          audioManager.isSpeakerphoneOn -> ROUTE_SPEAKER
          outputRoutes().contains(ROUTE_HEADSET) -> ROUTE_HEADSET
          hasEarpiece() -> ROUTE_EARPIECE
          else -> ROUTE_SPEAKER
        }
      }
    }
    val routes = outputRoutes()
    return when {
      routes.contains(ROUTE_BLUETOOTH) -> ROUTE_BLUETOOTH
      routes.contains(ROUTE_HEADSET) -> ROUTE_HEADSET
      else -> ROUTE_SPEAKER
    }
  }

  /**
   * Where the call should be heard: the speaker when forced; else a Bluetooth headset, then a
   * wired one; else the default route, which `setSpeakerOn(false)` turns to the earpiece.
   */
  private fun wantedRoute(available: Set<String>): String {
    if (speakerOn == true) return ROUTE_SPEAKER
    if (available.contains(ROUTE_BLUETOOTH)) return ROUTE_BLUETOOTH
    if (available.contains(ROUTE_HEADSET)) return ROUTE_HEADSET
    val onSpeaker = speakerOn ?: (defaultRoute == DefaultRoute.SPEAKER)
    return if (onSpeaker || !available.contains(ROUTE_EARPIECE)) ROUTE_SPEAKER else ROUTE_EARPIECE
  }

  /** On the main thread, while the call holds the audio. */
  private fun applyRoute() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val devices = audioManager.availableCommunicationDevices
      val wanted = wantedRoute(devices.map { routeOf(it.type) }.toSet())
      val device =
        devices
          .filter { routeOf(it.type) == wanted }
          .minByOrNull { DEVICE_PREFERENCE.indexOf(it.type).let { i -> if (i < 0) Int.MAX_VALUE else i } }
      if (device == null) {
        log("no communication device for $wanted")
        return
      }
      if (audioManager.communicationDevice?.id != device.id && !audioManager.setCommunicationDevice(device)) {
        log("setCommunicationDevice($wanted) refused")
      }
    } else {
      val available = outputRoutes() + (if (hasEarpiece()) setOf(ROUTE_EARPIECE) else emptySet())
      applyLegacyRoute(wantedRoute(available))
    }
  }

  @Suppress("DEPRECATION")
  private fun applyLegacyRoute(route: String) {
    if (route == ROUTE_BLUETOOTH) {
      audioManager.isSpeakerphoneOn = false
      if (!startedBluetoothSco) {
        startedBluetoothSco = true
        audioManager.startBluetoothSco()
        audioManager.isBluetoothScoOn = true
      }
      return
    }
    stopLegacyBluetoothSco()
    // A wired headset is heard over the earpiece by itself.
    audioManager.isSpeakerphoneOn = route == ROUTE_SPEAKER
  }

  @Suppress("DEPRECATION")
  private fun stopLegacyBluetoothSco() {
    if (!startedBluetoothSco) return
    startedBluetoothSco = false
    audioManager.isBluetoothScoOn = false
    audioManager.stopBluetoothSco()
  }

  private fun clearRoute() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audioManager.clearCommunicationDevice()
    } else {
      stopLegacyBluetoothSco()
      @Suppress("DEPRECATION")
      previousSpeakerphoneOn?.let { audioManager.isSpeakerphoneOn = it }
      previousSpeakerphoneOn = null
    }
  }

  private fun emitRouteIfChanged() {
    if (!isStarted) return
    val route = currentRoute()
    updateProximityWakeLock()
    if (route == lastEmittedRoute) return
    lastEmittedRoute = route
    log("route: $route")
    emitEvent(EVENT_ROUTE_CHANGE, Arguments.createMap().apply { putString("route", route) })
  }

  private fun outputRoutes(): Set<String> =
    audioManager
      .getDevices(AudioManager.GET_DEVICES_OUTPUTS)
      .map { routeOf(it.type) }
      .filter { it == ROUTE_BLUETOOTH || it == ROUTE_HEADSET }
      .toSet()

  private fun hasEarpiece(): Boolean =
    audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
      it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
    }

  // ---------------------------------------------------------------------------
  // Observers while a call is live
  // ---------------------------------------------------------------------------

  private fun addObservers() {
    if (deviceCallback != null) return
    // A headset plugged in or out, or Bluetooth connecting: pick the route again.
    val callback =
      object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) = devicesChanged()

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) = devicesChanged()
      }
    deviceCallback = callback
    audioManager.registerAudioDeviceCallback(callback, main)

    // Android resets the mode to normal when the app that set it neither plays nor records within
    // a few seconds (the mode watchdog, Android 12 and later). The call records once it has joined,
    // which can take longer, so the mode and route are put back when its recording starts.
    val recording =
      object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>?) =
          recordingChanged(configs)
      }
    recordingCallback = recording
    audioManager.registerAudioRecordingCallback(recording, main)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val listener = AudioManager.OnCommunicationDeviceChangedListener { emitRouteIfChanged() }
      communicationDeviceListener = listener
      audioManager.addOnCommunicationDeviceChangedListener(mainExecutor, listener)
    } else {
      val receiver =
        object : BroadcastReceiver() {
          override fun onReceive(context: Context?, intent: Intent?) = emitRouteIfChanged()
        }
      scoReceiver = receiver
      @Suppress("DEPRECATION")
      ContextCompat.registerReceiver(
        reactContext,
        receiver,
        IntentFilter(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED),
        ContextCompat.RECEIVER_NOT_EXPORTED,
      )
    }
  }

  private fun devicesChanged() {
    if (!isStarted) return
    applyRoute()
    emitRouteIfChanged()
  }

  /** This app's recordings only: the platform reports no other app's. */
  private fun recordingChanged(configs: List<AudioRecordingConfiguration>?) {
    if (!isStarted || configs.isNullOrEmpty() || isInterrupted) return
    if (audioManager.mode == AudioManager.MODE_IN_COMMUNICATION) return
    log("recording started in mode ${audioManager.mode}: restoring MODE_IN_COMMUNICATION")
    audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
    applyRoute()
    emitRouteIfChanged()
  }

  private fun removeObservers() {
    deviceCallback?.let { audioManager.unregisterAudioDeviceCallback(it) }
    deviceCallback = null
    recordingCallback?.let { audioManager.unregisterAudioRecordingCallback(it) }
    recordingCallback = null
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      (communicationDeviceListener as? AudioManager.OnCommunicationDeviceChangedListener)?.let {
        audioManager.removeOnCommunicationDeviceChangedListener(it)
      }
    }
    communicationDeviceListener = null
    scoReceiver?.let { safeUnregister(it) }
    scoReceiver = null
  }

  // ---------------------------------------------------------------------------
  // Screen
  // ---------------------------------------------------------------------------

  /** The screen stays on for the whole call, as a phone call's does. */
  private fun setKeepScreenOn(on: Boolean) {
    val window = reactContext.currentActivity?.window ?: return
    if (on) {
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    } else {
      window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  /**
   * The proximity sensor turns the screen off while the call is held to the ear, so only while it
   * is heard on the earpiece.
   */
  private fun updateProximityWakeLock() {
    val wanted = isStarted && currentRoute() == ROUTE_EARPIECE
    try {
      if (wanted) {
        val lock =
          proximityWakeLock
            ?: run {
              if (!powerManager.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) return
              powerManager
                .newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "StreamAgents:voiceProximity")
                .apply { setReferenceCounted(false) }
                .also { proximityWakeLock = it }
            }
        // Released when the route leaves the earpiece or the call stops.
        @Suppress("WakelockTimeout")
        if (!lock.isHeld) lock.acquire()
      } else {
        proximityWakeLock?.takeIf { it.isHeld }?.release(PowerManager.RELEASE_FLAG_WAIT_FOR_NO_PROXIMITY)
      }
    } catch (e: SecurityException) {
      // Without the WAKE_LOCK permission: the screen just stays on.
      log("proximity wake lock: $e")
    }
  }

  // ---------------------------------------------------------------------------
  // Device
  // ---------------------------------------------------------------------------

  /** The device, for the SFU's `ClientDetails`. */
  fun deviceDetails(): WritableMap =
    Arguments.createMap().apply {
      putString("osName", "android")
      putString("osVersion", Build.VERSION.RELEASE ?: "")
      putString("architecture", Build.SUPPORTED_ABIS.firstOrNull() ?: "")
      putString("deviceName", Build.MODEL ?: "")
      putString("deviceVersion", Build.DEVICE ?: "")
    }

  fun deviceState(): WritableMap =
    Arguments.createMap().apply {
      putString("thermalState", thermalStateName())
      putBoolean("isLowPowerMode", powerManager.isPowerSaveMode)
    }

  /** The thermal status by its name in the SFU's `AndroidThermalState`; empty below Android 10. */
  private fun thermalStateName(): String {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return ""
    return thermalStateName(powerManager.currentThermalStatus)
  }

  private fun startObservingDeviceState() {
    if (powerSaveReceiver != null) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val listener =
        PowerManager.OnThermalStatusChangedListener { status ->
          emitEvent(EVENT_THERMAL, Arguments.createMap().apply { putString("thermalState", thermalStateName(status)) })
        }
      thermalListener = listener
      powerManager.addThermalStatusListener(mainExecutor, listener)
    }
    val receiver =
      object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
          emitEvent(EVENT_POWER_MODE, Arguments.createMap().apply { putBoolean("isLowPowerMode", powerManager.isPowerSaveMode) })
        }
      }
    powerSaveReceiver = receiver
    ContextCompat.registerReceiver(
      reactContext,
      receiver,
      IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED),
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  private fun stopObservingDeviceState() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      (thermalListener as? PowerManager.OnThermalStatusChangedListener)?.let {
        powerManager.removeThermalStatusListener(it)
      }
    }
    thermalListener = null
    powerSaveReceiver?.let { safeUnregister(it) }
    powerSaveReceiver = null
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private fun safeUnregister(receiver: BroadcastReceiver) {
    try {
      reactContext.unregisterReceiver(receiver)
    } catch (_: IllegalArgumentException) {
      // Not registered.
    }
  }

  private fun ReadableMap.getStringSafe(key: String): String? =
    if (hasKey(key) && getType(key) == ReadableType.String) getString(key) else null

  private fun log(message: String) {
    Log.i(TAG, message)
  }

  companion object {
    const val NAME = "StreamAgentsAudio"
    private const val TAG = "StreamAgentsAudio"

    const val EVENT_ROUTE_CHANGE = "audioRouteChange"
    const val EVENT_INTERRUPTION = "audioInterruption"
    const val EVENT_THERMAL = "thermalStateChange"
    const val EVENT_POWER_MODE = "powerModeChange"

    private const val ROUTE_SPEAKER = "speaker"
    private const val ROUTE_EARPIECE = "earpiece"
    private const val ROUTE_HEADSET = "headset"
    private const val ROUTE_BLUETOOTH = "bluetooth"

    private const val ERROR_UNAVAILABLE = "unavailable"
    // As on iOS, where it is the session's activation that fails.
    private const val ERROR_AUDIO_SESSION = "audio-session"
    private const val ERROR_FOREGROUND_SERVICE = "foreground-service"
    private const val ERROR_STOPPED = "stopped"

    private const val SERVICE_START_TIMEOUT_MS = 5_000L

    /** Among devices of one route: LE Audio before classic Bluetooth, a headset before headphones. */
    private val DEVICE_PREFERENCE =
      listOf(
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_HEARING_AID,
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
      )

    /** Where a device is heard. Outputs a person hears around them count as the speaker. */
    private fun routeOf(type: Int): String =
      when (type) {
        AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> ROUTE_EARPIECE
        AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_USB_HEADSET,
        AudioDeviceInfo.TYPE_USB_DEVICE,
        AudioDeviceInfo.TYPE_USB_ACCESSORY,
        AudioDeviceInfo.TYPE_LINE_ANALOG,
        AudioDeviceInfo.TYPE_LINE_DIGITAL,
        AudioDeviceInfo.TYPE_AUX_LINE,
        -> ROUTE_HEADSET
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
        AudioDeviceInfo.TYPE_HEARING_AID,
        AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_BLE_SPEAKER,
        AudioDeviceInfo.TYPE_BLE_BROADCAST,
        -> ROUTE_BLUETOOTH
        else -> ROUTE_SPEAKER
      }

    /** By its name in the SFU's `AndroidThermalState`; an unknown future status is `UNSPECIFIED`. */
    private fun thermalStateName(status: Int): String =
      when (status) {
        PowerManager.THERMAL_STATUS_NONE -> "NONE"
        PowerManager.THERMAL_STATUS_LIGHT -> "LIGHT"
        PowerManager.THERMAL_STATUS_MODERATE -> "MODERATE"
        PowerManager.THERMAL_STATUS_SEVERE -> "SEVERE"
        PowerManager.THERMAL_STATUS_CRITICAL -> "CRITICAL"
        PowerManager.THERMAL_STATUS_EMERGENCY -> "EMERGENCY"
        PowerManager.THERMAL_STATUS_SHUTDOWN -> "SHUTDOWN"
        else -> "UNSPECIFIED"
      }
  }
}
