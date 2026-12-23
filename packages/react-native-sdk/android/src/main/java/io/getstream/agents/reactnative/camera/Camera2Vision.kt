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
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.hardware.camera2.params.OutputConfiguration
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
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
 * The capture session has two outputs, a pair every camera supports: a YUV reader the camera
 * streams into, and the preview. Each frame the reader gets is taken if [KeptFrames.due] says one
 * is due and none is being encoded; it is copied out, then made upright, scaled and encoded off
 * the camera's thread ([JpegFrames]). From Android 8 the session is made with the preview's output
 * deferred, so a preview attached once the camera is on joins the session without a new one.
 *
 * Every Camera2 callback and [CameraMachine] run on one `HandlerThread`, made when the camera is
 * started and ended once it has closed. A failure is reported once to [listener] and the camera
 * closed; nothing is tried again.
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
  private var stream: ImageReader? = null
  private var previewSurface: Surface? = null
  private var deferred: OutputConfiguration? = null
  private var deferralRefused = false
  private val retired = mutableListOf<Surface>()
  private val encoding = AtomicBoolean(false)
  private var exposing = 0
  private var exposed = false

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
      frameSizes = sizes(map.getOutputSizes(ImageFormat.YUV_420_888)),
      previewSizes = sizes(map.getOutputSizes(SurfaceTexture::class.java)),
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

  /**
   * Makes the session: the stream reader, and the preview. With no preview yet, its output is
   * deferred where the device allows, and a preview attached later is added to the same session.
   */
  private fun configure(texture: SurfaceTexture?) {
    val opened = device ?: return dispatch(Event.ConfigureFailed)
    val chosen = spec ?: return dispatch(Event.ConfigureFailed)
    if (texture != null && joinDeferred(texture, chosen)) return
    session = null
    deferred = null
    try {
      val streamTo = stream ?: streamReader(chosen).also { stream = it }
      previewSurface?.let(retired::add)
      previewSurface =
        texture?.let {
          it.setDefaultBufferSize(chosen.previewSize.width, chosen.previewSize.height)
          Surface(it)
        }
      val shown = previewSurface
      if (shown == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !deferralRefused) {
        val waiting =
          OutputConfiguration(
            android.util.Size(chosen.previewSize.width, chosen.previewSize.height),
            SurfaceTexture::class.java,
          )
        deferred = waiting
        opened.createCaptureSessionByOutputConfigurations(
          listOf(OutputConfiguration(streamTo.surface), waiting),
          sessionCallback(opened, texture, deferring = true),
          handler,
        )
      } else {
        @Suppress("DEPRECATION") // SessionConfiguration is API 28; this runs from 24.
        opened.createCaptureSession(
          listOfNotNull(shown, streamTo.surface),
          sessionCallback(opened, texture, deferring = false),
          handler,
        )
      }
    } catch (e: CameraAccessException) {
      dispatch(Event.ConfigureFailed)
    } catch (e: RuntimeException) {
      // IllegalStateException for a device already closed, IllegalArgumentException for a
      // surface it cannot draw to, or a reader that could not be made.
      if (deferred != null) refuseDeferral(texture) else dispatch(Event.ConfigureFailed)
    }
  }

  private fun sessionCallback(
    opened: CameraDevice,
    texture: SurfaceTexture?,
    deferring: Boolean,
  ) =
    object : CameraCaptureSession.StateCallback() {
      override fun onConfigured(made: CameraCaptureSession) {
        if (device !== opened) return made.close()
        session = made
        dispatch(Event.Configured)
      }

      override fun onConfigureFailed(made: CameraCaptureSession) {
        if (device !== opened) return
        if (deferring) refuseDeferral(texture) else dispatch(Event.ConfigureFailed)
      }
    }

  /** A device that cannot defer the preview's output gets sessions with every output from here. */
  private fun refuseDeferral(texture: SurfaceTexture?) {
    deferralRefused = true
    deferred = null
    configure(texture)
  }

  /** Adds [texture] to the session's deferred preview output, rather than making a new session. */
  private fun joinDeferred(texture: SurfaceTexture, chosen: CameraSpec): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val waiting = deferred ?: return false
    val running = session ?: return false
    deferred = null
    texture.setDefaultBufferSize(chosen.previewSize.width, chosen.previewSize.height)
    val surface = Surface(texture)
    return try {
      waiting.addSurface(surface)
      running.finalizeOutputConfigurations(listOf(waiting))
      previewSurface?.let(retired::add)
      previewSurface = surface
      dispatch(Event.Configured)
      true
    } catch (e: CameraAccessException) {
      surface.release()
      false
    } catch (e: RuntimeException) {
      surface.release()
      false
    }
  }

  private fun streamReader(spec: CameraSpec): ImageReader =
    ImageReader.newInstance(
        spec.frameSize.width,
        spec.frameSize.height,
        ImageFormat.YUV_420_888,
        2,
      )
      .apply { setOnImageAvailableListener(::onStreamed, handler) }

  /** Keeps the camera streaming into the reader, and the preview while there is one. */
  private fun startRepeating() {
    val made = session ?: return dispatch(Event.ConfigureFailed)
    val streamTo = stream ?: return dispatch(Event.ConfigureFailed)
    retired.forEach { it.release() }
    retired.clear()
    try {
      val request =
        made.device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
          addTarget(streamTo.surface)
          previewSurface?.let(::addTarget)
          set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO)
          if (previewSurface == null)
            slowest()?.let { set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, it) }
        }
      made.setRepeatingRequest(request.build(), exposure, handler)
    } catch (e: CameraAccessException) {
      return dispatch(Event.ConfigureFailed)
    } catch (e: RuntimeException) {
      return dispatch(Event.ConfigureFailed)
    }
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

  /** Notes once the camera's exposure has settled, so frames taken before it are not too dark. */
  private val exposure =
    object : CameraCaptureSession.CaptureCallback() {
      override fun onCaptureCompleted(
        session: CameraCaptureSession,
        request: CaptureRequest,
        result: TotalCaptureResult,
      ) {
        if (exposed) return
        exposing++
        exposed =
          when (result.get(CaptureResult.CONTROL_AE_STATE)) {
            null,
            CaptureResult.CONTROL_AE_STATE_CONVERGED,
            CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED,
            CaptureResult.CONTROL_AE_STATE_LOCKED -> true
            else -> exposing >= SETTLE_AT_MOST
          }
      }
    }

  /** Takes the frame the stream just gave if one is due and none is being encoded. */
  private fun onStreamed(reader: ImageReader) {
    val image =
      try {
        reader.acquireLatestImage()
      } catch (e: IllegalStateException) {
        null
      } ?: return
    try {
      if (!exposed || encoding.get()) return
      val how = sampling ?: return
      val kept = frames ?: return
      val chosen = spec ?: return
      val due = kept.due() ?: return
      val turn = JpegOrientation.degrees(chosen.sensorOrientation, displayRotation(), chosen.lens)
      val picture =
        try {
          JpegFrames.upright(image, turn, how.longestSide)
        } catch (e: RuntimeException) {
          null
        } ?: return
      encoding.set(true)
      encoder.execute {
        try {
          picture
            .jpeg(how.quality)
            ?.let { kept.keep(due, it) }
            ?.let(listener::onFrame)
        } finally {
          encoding.set(false)
        }
      }
    } finally {
      image.close()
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
    exposing = 0
    exposed = false
    device = null
    session = null
    deferred = null
    stream?.close()
    stream = null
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

    /** How many frames wait for the exposure to settle, for a camera that never says it has. */
    const val SETTLE_AT_MOST = 30
  }
}
