package io.getstream.agents.reactnative.camera

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.Image
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min

/** A frame from the camera's stream, made into the picture the agent is shown. */
internal object JpegFrames {
  /** The quality a frame is first encoded at, before it is scaled and turned. */
  private const val FIRST_PASS_QUALITY = 95

  /** A frame copied out of the camera's buffer, so the buffer can go back at once. */
  class Nv21(val bytes: ByteArray, val width: Int, val height: Int)

  /** [image], a `YUV_420_888` frame, copied as NV21 whatever its strides. */
  fun copy(image: Image): Nv21 {
    val width = image.width
    val height = image.height
    val out = ByteArray(width * height * 3 / 2)
    val y = image.planes[0]
    val luma = y.buffer.duplicate()
    var at = 0
    for (row in 0 until height) {
      val start = row * y.rowStride
      if (y.pixelStride == 1) {
        luma.position(start)
        luma.get(out, at, width)
        at += width
      } else {
        for (column in 0 until width) out[at++] = luma.get(start + column * y.pixelStride)
      }
    }
    val u = image.planes[1]
    val v = image.planes[2]
    for (row in 0 until height / 2) {
      for (column in 0 until width / 2) {
        out[at++] = v.buffer.get(row * v.rowStride + column * v.pixelStride)
        out[at++] = u.buffer.get(row * u.rowStride + column * u.pixelStride)
      }
    }
    return Nv21(out, width, height)
  }

  /**
   * [frame] turned [turn] degrees clockwise to stand upright, at most [longest] on its longest
   * side, as a JPEG at [quality]. Null if it could not be encoded: that frame is skipped.
   */
  fun encode(frame: Nv21, turn: Int, longest: Int, quality: Int): ByteArray? =
    try {
      encodeOrNull(frame, turn, longest, quality)
    } catch (e: RuntimeException) {
      null
    }

  private fun encodeOrNull(frame: Nv21, turn: Int, longest: Int, quality: Int): ByteArray? {
    val first = ByteArrayOutputStream()
    val yuv = YuvImage(frame.bytes, ImageFormat.NV21, frame.width, frame.height, null)
    if (!yuv.compressToJpeg(Rect(0, 0, frame.width, frame.height), FIRST_PASS_QUALITY, first)) {
      return null
    }
    val jpeg = first.toByteArray()
    val decoded = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size) ?: return null

    val scale = min(1f, longest.toFloat() / max(decoded.width, decoded.height))
    val transform =
      Matrix().apply {
        setScale(scale, scale)
        postRotate(turn.toFloat())
      }
    val upright =
      if (transform.isIdentity) {
        decoded
      } else {
        Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, transform, true).also {
          if (it !== decoded) decoded.recycle()
        }
      }

    val out = ByteArrayOutputStream()
    try {
      if (!upright.compress(Bitmap.CompressFormat.JPEG, quality, out)) return null
    } finally {
      upright.recycle()
    }
    return out.toByteArray()
  }
}
