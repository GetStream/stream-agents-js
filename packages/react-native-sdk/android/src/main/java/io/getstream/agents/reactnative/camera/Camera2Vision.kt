package io.getstream.agents.reactnative.camera

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Log
import android.view.Display
import android.view.Surface
import io.getstream.agents.reactnative.camera.CameraMachine.Command
import io.getstream.agents.reactnative.camera.CameraMachine.Event
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** How the camera is sampled for the agent, as `@stream-io/stream-agents`' `CameraFrames` says. */
internal data class Sampling(
  /** How often a frame is kept, in milliseconds. */
  val everyMs: Long,
  /** The longest side a frame is kept at, in pixels. */
  val longestSide: Int,
  /** The JPEG quality a frame is kept at, from 0 to 100. */
  val quality: Int,
  /** How many frames are kept. */
  val keep: Int,
)

/**
 * This device's camera through Camera2, sampled into [KeptFrames] for the agent: Stream Agents
 * Android's `Camera2Vision`, telling [listener] what it does in place of its state flows.
 *
 * The capture session has two outputs, a pair every camera supports: a JPEG reader the stills go
 * to, and either the attached preview or, with none, a small YUV reader that keeps the camera
 * running so exposure and focus stay settled. Every [Sampling.everyMs] a still is captured if
 * [KeptFrames.due] says one is due and none is in flight; it is made upright, scaled and encoded
 * off the camera's thread ([JpegFrames]) and kept with the moment it was asked for.
 *
 * Every Camera2 callback, the tick and [CameraMachine] run on one `HandlerThread`, made when the
 * camera is started and ended once it has closed. A failure is reported once to [listener] and
 * the camera closed; nothing is tried again.
 */
internal class Camera2Vision(context: Context, private val listener: Listener) {
  /** What the camera does, told on its own thread. */
  interface Listener {
    fun onState(state: CameraState)

    /** What the preview shows, or null while the camera is not on. */
    fun onPreview(geometry: PreviewGeometry?)

    fun onFrame(frame: KeptFrames.Frame)
  }

  private val context = context.applicationContext

  /** What the camera is doing now. */
  @Volatile
  var state: CameraState = CameraState.Off
    private set

  /** What the preview shows, or null while the camera is not on. */
  @Volatile
  var preview: PreviewGeometry? = null
    private set

  /** How the camera is sampled, and where its frames go: set by [start]. */
  @Volatile private var sampling: Sampling? = null
  @Volatile private var frames: KeptFrames? = null

  /** Guards the thread, and the count of calls posted to it but not yet run. */
  private val lock = Any()
  private var thread: HandlerThread? = null
  private var handler: Handler? = null
  private var posted = 0

  /** One encode at a time, off the camera's thread. */
  private val encoder: ExecutorService = Executors.newSingleThreadExecutor()

  // Everything below is the camera thread's.
  private val machine = CameraMachine()
  private val queue = ArrayDeque<Event>()
  private var dispatching = false
  private var spec: CameraSpec? = null
  private var device: CameraDevice? = null
  private var session: CameraCaptureSession? = null
  private var stills: ImageReader? = null
  private var keepAlive: ImageReader? = null
  private var previewSurface: Surface? = null
  private val retired = mutableListOf<Surface>()
  private var pendingDue: KeptFrames.Due? = null
  private var capturedAt = 0L
  private val capturing = AtomicBoolean(false)
  private var ticking = false

  /** Turns the camera on, or keeps it on, sampling it into [into]. Any thread. */
  fun start(how: Sampling, into: KeptFrames) = post {
    // Frames go to this start's store, whatever the camera was doing.
    sampling = how
    frames = into
    val opened = spec
    if (machine.active && opened != null) {
      // Opening or on already, so the camera is not looked up again. Still opening after a stop,
      // this start takes the stop back, as `CameraMachine` does; on already, it is told so again,
      // since nothing else will be.
      dispatch(Event.Start(opened.id, opened.lens))
      (state as? CameraState.On)?.let(listener::onState)
      return@post
    }
    when (val found = find(how.longestSide)) {
      is Found.Camera -> {
        spec = found.spec
        dispatch(Event.Start(found.spec.id, found.spec.lens))
      }
      is Found.Refused -> {
        dispatch(Event.OpenRefused(found.failure))
        // Refused while the last camera closes, the machine reports nothing: this start is told.
        val refused = CameraState.Failed(found.failure)
        if (state != refused) listener.onState(refused)
      }
    }
  }

  /** Turns the camera off, unless it is off. Any thread; never waits for it to close. */
  fun stop() {
    synchronized(lock) { if (handler == null && state == CameraState.Off) return }
    post { dispatch(Event.Stop) }
  }

  /** Draws the preview into [texture], in place of any other. */
  fun attachPreview(texture: SurfaceTexture) = post { dispatch(Event.PreviewAttached(texture)) }

  /** Stops drawing into [texture], if it is the one attached. */
  fun detachPreview(texture: SurfaceTexture) = post { dispatch(Event.PreviewDetached(texture)) }

  /** Runs [block] on the camera's thread, starting one if none is running. */
  private fun post(block: () -> Unit) {
    val target =
      synchronized(lock) {
        posted++
        handler
          ?: HandlerThread(THREAD).let {
            it.start()
            thread = it
            Handler(it.looper).also { made -> handler = made }
          }
      }
    target.post {
      synchronized(lock) { posted-- }
      block()
      endIfIdle()
    }
  }

  /** Ends the camera's thread once nothing is open and no call is waiting to run on it. */
  private fun endIfIdle() {
    if (!machine.idle || device != null) return
    synchronized(lock) {
      if (posted > 0) return
      thread?.quitSafely()
      thread = null
      handler = null
    }
  }

  private sealed interface Found {
    class Camera(val spec: CameraSpec) : Found

    class Refused(val failure: CameraFailure) : Found
  }

  /** The camera to open, or why there is none to have. */
  private fun find(longest: Int): Found {
    if (
      context.checkSelfPermission(Manifest.permission.CAMERA) !=
        PackageManager.PERMISSION_GRANTED
    )
      return Found.Refused(CameraFailure.NO_PERMISSION)
    val manager = manager() ?: return Found.Refused(CameraFailure.NO_CAMERA)
    val cameras =
      try {
        manager.cameraIdList.mapNotNull { info(manager, it) }
      } catch (e: CameraAccessException) {
        return Found.Refused(refusal(e))
      } catch (e: SecurityException) {
        return Found.Refused(CameraFailure.NO_PERMISSION)
      } catch (e: RuntimeException) {
        return Found.Refused(CameraFailure.ERROR)
      }
    val chosen =
      CameraChooser.choose(cameras, longest) ?: return Found.Refused(CameraFailure.NO_CAMERA)
    return Found.Camera(chosen)
  }

  private fun manager(): CameraManager? = context.getSystemService(CameraManager::class.java)

  private fun info(manager: CameraManager, id: String): CameraInfo? {
    val characteristics = manager.getCameraCharacteristics(id)
    val lens =
      when (characteristics.get(CameraCharacteristics.LENS_FACING)) {
        CameraCharacteristics.LENS_FACING_BACK -> Lens.BACK
        CameraCharacteristics.LENS_FACING_FRONT -> Lens.FRONT
        else -> return null
      }
    val map =
      characteristics.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
        ?: return null
    fun sizes(of: Array<android.util.Size>?) = of.orEmpty().map { Size(it.width, it.height) }
    return CameraInfo(
      id = id,
      lens = lens,
      sensorOrientation = characteristics.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 0,
      jpegSizes = sizes(map.getOutputSizes(ImageFormat.JPEG)),
      previewSizes = sizes(map.getOutputSizes(SurfaceTexture::class.java)),
      keepAliveSizes = sizes(map.getOutputSizes(ImageFormat.YUV_420_888)),
    )
  }

  /** Feeds [event] to the machine and carries out what it says, including what that leads to. */
  private fun dispatch(event: Event) {
    queue.addLast(event)
    if (dispatching) return
    dispatching = true
    try {
      while (queue.isNotEmpty()) machine.on(queue.removeFirst()).forEach(::run)
    } finally {
      dispatching = false
    }
  }

  private fun run(command: Command) {
    when (command) {
      is Command.Open -> open(command.id)
      is Command.Configure -> configure(command.preview as? SurfaceTexture)
      Command.StartRepeating -> startRepeating()
      Command.Close -> close()
      is Command.Report -> report(command.state)
    }
  }

  private fun report(state: CameraState) {
    val chosen = spec
    preview =
      if (state is CameraState.On && chosen != null) {
        PreviewGeometry(
          chosen.previewSize,
          chosen.sensorOrientation,
          chosen.lens == Lens.FRONT,
        )
      } else {
        null
      }
    this.state = state
    listener.onPreview(preview)
    listener.onState(state)
    // Names no camera: what it is doing, or why it stopped.
    when (state) {
      CameraState.Off -> Log.d(TAG, "Camera off")
      CameraState.Opening -> Log.d(TAG, "Camera opening")
      is CameraState.On -> Log.d(TAG, "Camera on")
      is CameraState.Failed -> Log.w(TAG, "Camera failed: ${state.reason}")
    }
  }

  @SuppressLint(
    "MissingPermission"
  ) // find() checked CAMERA before Start, and a refusal is mapped.
  private fun open(id: String) {
    val manager = manager() ?: return dispatch(Event.OpenRefused(CameraFailure.NO_CAMERA))
    try {
      manager.openCamera(id, deviceCallback, handler)
    } catch (e: CameraAccessException) {
      dispatch(Event.OpenRefused(refusal(e)))
    } catch (e: SecurityException) {
      dispatch(Event.OpenRefused(CameraFailure.NO_PERMISSION))
    } catch (e: IllegalArgumentException) {
      // The camera went away between being found and opened.
      dispatch(Event.OpenRefused(CameraFailure.NO_CAMERA))
    }
  }

  private val deviceCallback =
    object : CameraDevice.StateCallback() {
      override fun onOpened(camera: CameraDevice) {
        device = camera
        dispatch(Event.Opened)
      }

      override fun onDisconnected(camera: CameraDevice) {
        device = camera
        dispatch(Event.Disconnected)
      }

      override fun onError(camera: CameraDevice, error: Int) {
        device = camera
        dispatch(Event.Error(error))
      }

      override fun onClosed(camera: CameraDevice) {
        if (camera !== device) return
        release()
        dispatch(Event.Closed)
        endIfIdle()
      }
    }

  /** Makes the session: the stills reader, and the preview or the keep-alive reader. */
  private fun configure(texture: SurfaceTexture?) {
    val opened = device ?: return dispatch(Event.ConfigureFailed)
    val chosen = spec ?: return dispatch(Event.ConfigureFailed)
    stopTicking()
    session = null
    try {
      val stillsTo = stills ?: stillsReader(chosen).also { stills = it }
      val target =
        if (texture != null) {
          texture.setDefaultBufferSize(
            chosen.previewSize.width,
            chosen.previewSize.height,
          )
          previewSurface?.let(retired::add)
          Surface(texture).also { previewSurface = it }
        } else {
          previewSurface?.let(retired::add)
          previewSurface = null
          (keepAlive ?: keepAliveReader(chosen).also { keepAlive = it }).surface
        }
      @Suppress("DEPRECATION") // SessionConfiguration is API 28; this runs from 24.
      opened.createCaptureSession(
        listOf(target, stillsTo.surface),
        object : CameraCaptureSession.StateCallback() {
          override fun onConfigured(made: CameraCaptureSession) {
            if (device !== opened) return made.close()
            session = made
            dispatch(Event.Configured)
          }

          override fun onConfigureFailed(made: CameraCaptureSession) {
            if (device !== opened) return
            dispatch(Event.ConfigureFailed)
          }
        },
        handler,
      )
    } catch (e: CameraAccessException) {
      dispatch(Event.ConfigureFailed)
    } catch (e: RuntimeException) {
      // IllegalStateException for a device already closed, IllegalArgumentException for a
      // surface it cannot draw to, or a reader that could not be made.
      dispatch(Event.ConfigureFailed)
    }
  }

  private fun stillsReader(spec: CameraSpec): ImageReader =
    ImageReader.newInstance(spec.jpegSize.width, spec.jpegSize.height, ImageFormat.JPEG, 2)
      .apply { setOnImageAvailableListener(::onStill, handler) }

  private fun keepAliveReader(spec: CameraSpec): ImageReader =
    ImageReader.newInstance(
        spec.keepAliveSize.width,
        spec.keepAliveSize.height,
        ImageFormat.YUV_420_888,
        2,
      )
      .apply { setOnImageAvailableListener({ it.acquireLatestImage()?.close() }, handler) }

  /** Keeps the camera running into the preview, or the keep-alive reader, and starts sampling. */
  private fun startRepeating() {
    val made = session ?: return dispatch(Event.ConfigureFailed)
    val target = previewSurface ?: keepAlive?.surface ?: return dispatch(Event.ConfigureFailed)
    retired.forEach { it.release() }
    retired.clear()
    try {
      val request =
        made.device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
          addTarget(target)
          set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
          if (previewSurface == null)
            slowest()?.let { set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, it) }
        }
      made.setRepeatingRequest(request.build(), null, handler)
    } catch (e: CameraAccessException) {
      return dispatch(Event.ConfigureFailed)
    } catch (e: RuntimeException) {
      return dispatch(Event.ConfigureFailed)
    }
    startTicking()
  }

  /** The lowest frame rate the camera's exposure offers, for a camera nobody is watching. */
  private fun slowest(): android.util.Range<Int>? {
    val id = spec?.id ?: return null
    val ranges =
      try {
        manager()
          ?.getCameraCharacteristics(id)
          ?.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
      } catch (e: CameraAccessException) {
        null
      }
    return ranges.orEmpty().minWithOrNull(compareBy({ it.upper }, { it.lower }))
  }

  private val tick =
    object : Runnable {
      override fun run() {
        if (!ticking) return
        sample()
        handler?.postDelayed(this, sampling?.everyMs ?: return)
      }
    }

  private fun startTicking() {
    if (ticking) return
    ticking = true
    handler?.post(tick)
  }

  private fun stopTicking() {
    ticking = false
    handler?.removeCallbacks(tick)
  }

  /** Captures a still if one is due and none is in flight. */
  private fun sample() {
    val running = session ?: return
    val stillsTo = stills ?: return
    val chosen = spec ?: return
    val kept = frames ?: return
    if (capturing.get()) {
      // A capture the camera never answered, such as one lost with a session, is given up.
      if (SystemClock.elapsedRealtime() - capturedAt < STUCK_AFTER_MS) return
      pendingDue = null
      capturing.set(false)
    }
    val due = kept.due() ?: return
    capturing.set(true)
    capturedAt = SystemClock.elapsedRealtime()
    pendingDue = due
    try {
      val request =
        running.device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply {
          addTarget(stillsTo.surface)
          set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
          set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
          set(CaptureRequest.FLASH_MODE, CaptureRequest.FLASH_MODE_OFF)
          set(CaptureRequest.JPEG_QUALITY, STILL_QUALITY)
          set(
            CaptureRequest.JPEG_ORIENTATION,
            JpegOrientation.degrees(
              chosen.sensorOrientation,
              displayRotation(),
              chosen.lens,
            ),
          )
        }
      running.capture(request.build(), stillFailed, handler)
    } catch (e: CameraAccessException) {
      skipped()
    } catch (e: RuntimeException) {
      skipped()
    }
  }

  private val stillFailed =
    object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureFailed(
        session: CameraCaptureSession,
        request: CaptureRequest,
        failure: CaptureFailure,
      ) = skipped()
    }

  /** A still not taken: nothing is kept, and the next one due is tried as usual. */
  private fun skipped() {
    pendingDue = null
    capturing.set(false)
  }

  private fun onStill(reader: ImageReader) {
    val image =
      try {
        reader.acquireLatestImage()
      } catch (e: IllegalStateException) {
        null
      } ?: return
    val bytes =
      try {
        val buffer = image.planes[0].buffer
        ByteArray(buffer.remaining()).also { buffer.get(it) }
      } catch (e: RuntimeException) {
        null
      } finally {
        image.close()
      }
    val due = pendingDue
    pendingDue = null
    val how = sampling
    val kept = frames
    if (bytes == null || due == null || how == null || kept == null) return skipped()
    encoder.execute {
      try {
        JpegFrames.normalize(bytes, how.longestSide, how.quality)
          ?.let { kept.keep(due, it) }
          ?.let(listener::onFrame)
      } finally {
        capturing.set(false)
      }
    }
  }

  private fun displayRotation(): Int {
    val display =
      context
        .getSystemService(DisplayManager::class.java)
        ?.getDisplay(Display.DEFAULT_DISPLAY)
    return when (display?.rotation) {
      Surface.ROTATION_90 -> 90
      Surface.ROTATION_180 -> 180
      Surface.ROTATION_270 -> 270
      else -> 0
    }
  }

  /** Closes the session and the camera; [release] follows once it has closed. */
  private fun close() {
    stopTicking()
    skipped()
    val running = session
    session = null
    try {
      running?.close()
    } catch (e: RuntimeException) {
      // Already closed with its camera.
    }
    val open = device
    if (open == null) {
      // Nothing was opened, so no close will be called back: it is closed now.
      release()
      dispatch(Event.Closed)
      return
    }
    try {
      open.close()
    } catch (e: RuntimeException) {
      // Closing twice is allowed; anything else leaves the camera to the system.
    }
  }

  /** Lets go of everything the open camera used, once it has closed. */
  private fun release() {
    stopTicking()
    device = null
    session = null
    stills?.close()
    stills = null
    keepAlive?.close()
    keepAlive = null
    previewSurface?.release()
    previewSurface = null
    retired.forEach { it.release() }
    retired.clear()
  }

  private fun refusal(e: CameraAccessException): CameraFailure =
    when (e.reason) {
      CameraAccessException.CAMERA_IN_USE,
      CameraAccessException.MAX_CAMERAS_IN_USE -> CameraFailure.IN_USE
      CameraAccessException.CAMERA_DISABLED -> CameraFailure.DISABLED
      CameraAccessException.CAMERA_DISCONNECTED -> CameraFailure.DISCONNECTED
      else -> CameraFailure.ERROR
    }

  private companion object {
    const val TAG = "StreamAgents"
    const val THREAD = "stream-agents-camera"

    /** The camera's own JPEG quality; the still is encoded again at [Sampling.quality]. */
    const val STILL_QUALITY: Byte = 90

    /** How long a still may take before it is given up as lost. */
    const val STUCK_AFTER_MS = 2_000L
  }
}
