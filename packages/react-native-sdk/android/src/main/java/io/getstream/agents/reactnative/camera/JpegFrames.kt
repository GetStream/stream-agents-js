package io.getstream.agents.reactnative.camera

import android.graphics.ImageFormat
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.Image
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.max

/** A frame from the camera's stream, made into the picture the agent is shown. */
internal object JpegFrames {
  /** A picture in the NV21 layout `YuvImage` encodes: the luma plane, then V and U interleaved. */
  class Nv21(val bytes: ByteArray, val width: Int, val height: Int) {
    /** This picture as a JPEG at [quality]. Null if it could not be encoded. */
    fun jpeg(quality: Int): ByteArray? =
      try {
        val out = ByteArrayOutputStream()
        val yuv = YuvImage(bytes, ImageFormat.NV21, width, height, null)
        if (yuv.compressToJpeg(Rect(0, 0, width, height), quality, out)) out.toByteArray()
        else null
      } catch (e: RuntimeException) {
        null
      }
  }

  /**
   * [image], a `YUV_420_888` frame, turned [turn] degrees clockwise to stand upright and scaled
   * down so its longest side is at most [longest], as NV21. Both sides are even, which NV21 needs;
   * null for a frame too small to have any.
   *
   * Each output pixel is the nearest source pixel, which is enough for a model to look at and
   * costs one read per pixel.
   */
  fun upright(image: Image, turn: Int, longest: Int): Nv21? {
    val width = image.width
    val height = image.height
    val turned = turn.mod(360)
    val sideways = turned == 90 || turned == 270
    val uprightWidth = if (sideways) height else width
    val uprightHeight = if (sideways) width else height
    val side = max(uprightWidth, uprightHeight)
    fun scaled(length: Int) =
      if (side <= longest) length else (length.toLong() * longest / side).toInt()
    val outWidth = scaled(uprightWidth) and 1.inv()
    val outHeight = scaled(uprightHeight) and 1.inv()
    if (outWidth < 2 || outHeight < 2) return null

    val (yPlane, uPlane, vPlane) = image.planes
    val luma = bytes(yPlane.buffer)
    val u = bytes(uPlane.buffer)
    val v = bytes(vPlane.buffer)

    // Turning swaps which source axis an output row and column walk along, so each output pixel's
    // source offset is one term from its row and one from its column.
    fun sourceRow(y: Int) = if (turned == 180 || turned == 90) height - 1 - y else y
    fun sourceColumn(x: Int) = if (turned == 180 || turned == 270) width - 1 - x else x
    fun along(count: Int, length: Int) = IntArray(count) { (it.toLong() * length / count).toInt() }
    val down = along(outHeight, uprightHeight)
    val across = along(outWidth, uprightWidth)
    fun offsets(rowStride: Int, pixelStride: Int, shift: Int): Pair<IntArray, IntArray> {
      val forRow = IntArray(outHeight)
      val forColumn = IntArray(outWidth)
      if (sideways) {
        for (r in 0 until outHeight) forRow[r] = (sourceColumn(down[r]) shr shift) * pixelStride
        for (c in 0 until outWidth) forColumn[c] = (sourceRow(across[c]) shr shift) * rowStride
      } else {
        for (r in 0 until outHeight) forRow[r] = (sourceRow(down[r]) shr shift) * rowStride
        for (c in 0 until outWidth) forColumn[c] = (sourceColumn(across[c]) shr shift) * pixelStride
      }
      return forRow to forColumn
    }

    val out = ByteArray(outWidth * outHeight * 3 / 2)
    var i = 0
    val (lumaRow, lumaColumn) = offsets(yPlane.rowStride, yPlane.pixelStride, 0)
    for (r in 0 until outHeight) {
      val base = lumaRow[r]
      for (c in 0 until outWidth) out[i++] = luma[base + lumaColumn[c]]
    }
    val (uRow, uColumn) = offsets(uPlane.rowStride, uPlane.pixelStride, 1)
    val (vRow, vColumn) = offsets(vPlane.rowStride, vPlane.pixelStride, 1)
    for (r in 0 until outHeight step 2) {
      val uBase = uRow[r]
      val vBase = vRow[r]
      for (c in 0 until outWidth step 2) {
        out[i++] = v[vBase + vColumn[c]]
        out[i++] = u[uBase + uColumn[c]]
      }
    }
    return Nv21(out, outWidth, outHeight)
  }

  private fun bytes(buffer: ByteBuffer): ByteArray {
    val from = buffer.duplicate().apply { rewind() }
    return ByteArray(from.remaining()).also { from.get(it) }
  }
}
