package io.getstream.agents.reactnative.camera

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.SurfaceTexture
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.WritableMap
import kotlin.math.roundToInt

/**
 * This device's camera for the agent, behind the `StreamAgentsCamera` TurboModule
 * (`NativeStreamAgentsCamera.ts`) and the `StreamAgentsCameraPreview` view: one per process, as
 * the device has one camera to open. It is never sent on the call.
 *
 * [start] opens the back camera, or the front one on a device with no back camera, and resolves
 * once it is on. While it is on, a still is sampled every `everyMs` into [KeptFrames], and each
 * one kept is told to JS as a `cameraFrame` event; [jpeg] hands one over when the agent asks. It
 * goes off by itself when the app goes to the background or the camera fails, telling JS with a
 * `cameraEnded` event, and stays off until started again. [stop] forgets every frame kept.
 */
internal object StreamAgentsCamera {
  const val NAME = "StreamAgentsCamera"
  const val EVENT_FRAME = "cameraFrame"
  const val EVENT_ENDED = "cameraEnded"

  /** Tells a preview what to draw, and when. */
  interface PreviewListener {
    fun onPreview(geometry: PreviewGeometry?)
  }

  private val lock = Any()
  private val main by lazy { Handler(Looper.getMainLooper()) }

  // Under [lock].
  private var vision: Camera2Vision? = null
  private var emit: ((String, WritableMap) -> Unit)? = null
  private var frames: KeptFrames? = null
  /** Whether JS asked for the camera and has not turned it off since, nor seen it end. */
  private var running = false
  /** The starts waiting for the camera to come on. */
  private val starting = mutableListOf<Promise>()
  private val previews = mutableListOf<PreviewListener>()

  /** Turns the camera off when the app goes to the background. Main thread only. */
  private val foreground by lazy { AppForeground { ended("background") } }

  private val listener =
    object : Camera2Vision.Listener {
      override fun onState(state: CameraState) {
        when (state) {
          is CameraState.On -> waiting().forEach { it.resolve(null) }
          is CameraState.Failed -> ended(reason(state.reason))
          CameraState.Off,
          CameraState.Opening -> Unit
        }
      }

      override fun onPreview(geometry: PreviewGeometry?) {
        val listening = synchronized(lock) { previews.toList() }
        main.post { listening.forEach { it.onPreview(geometry) } }
      }

      override fun onFrame(frame: KeptFrames.Frame) {
        val send = synchronized(lock) { if (running && frames != null) emit else null }
        send?.invoke(
          EVENT_FRAME,
          Arguments.createMap().apply {
            putInt("id", frame.id)
            putDouble("capturedAt", frame.capturedAt.toDouble())
          },
        )
      }
    }

  /** Sends events to the JS of the module wired to it, until it is detached. */
  fun attach(emitEvent: (String, WritableMap) -> Unit) {
    synchronized(lock) { emit = emitEvent }
  }

  /**
   * Lets go of the JS that went away, turning off the camera it left on. Events keep going to a
   * newer module attached since, as on a reload whose new module comes up before the old one is
   * let go of.
   */
  fun detach(emitEvent: (String, WritableMap) -> Unit) {
    synchronized(lock) { if (emit === emitEvent) emit = null }
    stop()
  }

  /**
   * `granted`, `denied`, or `undeclared` when the app's manifest has no `CAMERA`: the camera was
   * not opted into. Asks nobody: JS asks for it with `PermissionsAndroid`.
   */
  fun permission(context: Context): String {
    if (!declared(context)) return "undeclared"
    return if (
      context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    ) {
      "granted"
    } else {
      "denied"
    }
  }

  /**
   * Turns the camera on, sampling a frame every [everyMs] at most [longestSide] pixels on its
   * longest side, at [quality] (0 to 1), the newest [keep] of them kept. Resolves once it is on,
   * or once a stop came first; rejects with why it can't be had.
   */
  fun start(
    context: Context,
    everyMs: Double,
    longestSide: Double,
    quality: Double,
    keep: Double,
    promise: Promise,
  ) {
    val sampling =
      Sampling(
        everyMs = everyMs.toLong().coerceAtLeast(1),
        longestSide = longestSide.toInt().coerceAtLeast(1),
        quality = (quality * 100).roundToInt().coerceIn(1, 100),
        keep = keep.toInt().coerceAtLeast(1),
      )
    val camera: Camera2Vision
    val into: KeptFrames
    synchronized(lock) {
      if (running) {
        // On, or coming on: settled with the start under way, if there is one.
        if (starting.isEmpty()) promise.resolve(null) else starting += promise
        return
      }
      camera = vision ?: Camera2Vision(context.applicationContext, listener).also { vision = it }
      into = KeptFrames(sampling.everyMs, sampling.keep)
      frames = into
      running = true
      starting += promise
    }
    main.post { foreground.start() }
    camera.start(sampling, into)
  }

  /** Turns the camera off and forgets what it showed. A start waiting for it resolves. */
  fun stop() {
    val camera: Camera2Vision?
    synchronized(lock) {
      if (!running) return
      running = false
      frames?.clear()
      frames = null
      camera = vision
    }
    camera?.stop()
    main.post { foreground.stop() }
    waiting().forEach { it.resolve(null) }
  }

  /** Frame [id] as a base64 JPEG, while it is kept. */
  fun jpeg(id: Double, promise: Promise) {
    val frame = synchronized(lock) { frames }?.get(id.toInt())
    if (frame == null) {
      promise.reject("frame-gone", "the camera no longer keeps frame ${id.toInt()}")
      return
    }
    promise.resolve(Base64.encodeToString(frame.jpeg, Base64.NO_WRAP))
  }

  /** Draws the camera into [texture], and tells [listener] what it shows. Main thread. */
  fun attachPreview(context: Context, texture: SurfaceTexture, listener: PreviewListener) {
    val camera =
      synchronized(lock) {
        if (listener !in previews) previews += listener
        vision ?: Camera2Vision(context.applicationContext, this.listener).also { vision = it }
      }
    listener.onPreview(camera.preview)
    camera.attachPreview(texture)
  }

  /** Stops drawing into [texture], and telling [listener]. Main thread. */
  fun detachPreview(texture: SurfaceTexture, listener: PreviewListener) {
    val camera =
      synchronized(lock) {
        previews -= listener
        vision
      }
    camera?.detachPreview(texture)
  }

  /** What the preview shows now, or null while the camera is not on. */
  fun preview(): PreviewGeometry? = synchronized(lock) { vision }?.preview

  /**
   * The camera went off by itself: it failed, or the app went to the background. A start still
   * waiting for it is rejected with why it failed; otherwise JS is told with `cameraEnded`. Gone
   * to the background is no failure: a start waiting for it resolves, and is told the same way.
   */
  private fun ended(reason: String) {
    val send: ((String, WritableMap) -> Unit)?
    val waiting: List<Promise>
    synchronized(lock) {
      if (!running) return
      send = emit
      waiting = if (reason == "background") emptyList() else waiting()
    }
    stop()
    if (waiting.isNotEmpty()) {
      waiting.forEach { it.reject(reason, message(reason)) }
      return
    }
    send?.invoke(EVENT_ENDED, Arguments.createMap().apply { putString("reason", reason) })
  }

  /** Takes the starts waiting for the camera, to settle them. */
  private fun waiting(): List<Promise> =
    synchronized(lock) { starting.toList().also { starting.clear() } }

  private fun declared(context: Context): Boolean =
    try {
      val info =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          context.packageManager.getPackageInfo(
            context.packageName,
            PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()),
          )
        } else {
          @Suppress("DEPRECATION")
          context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        }
      info.requestedPermissions?.contains(Manifest.permission.CAMERA) == true
    } catch (e: PackageManager.NameNotFoundException) {
      false
    }

  private fun reason(failure: CameraFailure): String =
    when (failure) {
      CameraFailure.NO_CAMERA -> "no-camera"
      CameraFailure.NO_PERMISSION -> "no-permission"
      CameraFailure.IN_USE -> "in-use"
      CameraFailure.DISABLED -> "disabled"
      CameraFailure.DISCONNECTED -> "disconnected"
      CameraFailure.ERROR -> "error"
    }

  private fun message(reason: String): String =
    when (reason) {
      "no-camera" -> "this device has no camera to look through"
      "no-permission" -> "the app does not hold the CAMERA permission"
      "in-use" -> "another app has the camera"
      "disabled" -> "a device policy turned the camera off"
      "disconnected" -> "the camera went away"
      else -> "the camera failed"
    }
}
