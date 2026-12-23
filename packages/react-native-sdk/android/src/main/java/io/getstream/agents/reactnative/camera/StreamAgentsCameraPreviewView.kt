package io.getstream.agents.reactnative.camera

import android.content.Context
import android.graphics.SurfaceTexture
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.view.Surface
import android.view.TextureView

/**
 * What this device's camera shows while the agent can look through it: the `VoiceCameraPreview`
 * view, drawn by the same capture session the agent's frames come from. It draws nothing while
 * the camera is off. It fills its bounds, cropping the picture's edges rather than leaving bars;
 * a front lens is shown mirrored. Stream Agents Android's `VoiceCameraPreview`, as a view.
 */
internal class StreamAgentsCameraPreviewView(context: Context) :
  TextureView(context), TextureView.SurfaceTextureListener, StreamAgentsCamera.PreviewListener {
  private var texture: SurfaceTexture? = null
  private var geometry: PreviewGeometry? = null

  /**
   * Turns the picture as the display turns. React Native lays a view out again only when its frame
   * changes, which a turn may leave as it was, and a turn by 180 degrees always does.
   */
  private val turned =
    object : DisplayManager.DisplayListener {
      override fun onDisplayChanged(displayId: Int) {
        if (displayId == display?.displayId) transform()
      }

      override fun onDisplayAdded(displayId: Int) = Unit

      override fun onDisplayRemoved(displayId: Int) = Unit
    }

  init {
    surfaceTextureListener = this
    isOpaque = false
    addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> transform() }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    displays()?.registerDisplayListener(turned, Handler(Looper.getMainLooper()))
    // It may have turned while this was off screen.
    transform()
    surfaceTexture?.let(::attach)
  }

  override fun onDetachedFromWindow() {
    displays()?.unregisterDisplayListener(turned)
    detach()
    super.onDetachedFromWindow()
  }

  /** Stops drawing, for a view React Native dropped. */
  fun detach() {
    texture?.let { StreamAgentsCamera.detachPreview(it, this) }
    texture = null
  }

  override fun onPreview(geometry: PreviewGeometry?) {
    this.geometry = geometry
    transform()
  }

  override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
    attach(surface)
  }

  override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {
    transform()
  }

  override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
    StreamAgentsCamera.detachPreview(surface, this)
    if (texture === surface) texture = null
    return true
  }

  override fun onSurfaceTextureUpdated(surface: SurfaceTexture) = Unit

  private fun displays(): DisplayManager? = context.getSystemService(DisplayManager::class.java)

  private fun attach(surface: SurfaceTexture) {
    if (texture === surface) return
    texture = surface
    StreamAgentsCamera.attachPreview(context, surface, this)
    transform()
  }

  private fun transform() {
    val shown = geometry ?: return
    val rotation =
      when (display?.rotation) {
        Surface.ROTATION_90 -> 90
        Surface.ROTATION_180 -> 180
        Surface.ROTATION_270 -> 270
        else -> 0
      }
    setTransform(PreviewTransform.matrix(width, height, shown, rotation))
  }
}
