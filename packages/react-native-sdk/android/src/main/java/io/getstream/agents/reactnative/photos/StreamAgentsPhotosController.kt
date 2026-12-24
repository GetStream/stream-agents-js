package io.getstream.agents.reactnative.photos

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal class StreamAgentsPhotosController(private val context: Context) {
  private val executor = Executors.newSingleThreadExecutor()

  fun shrinkPhoto(uri: String, longestSide: Double, quality: Double, promise: Promise) {
    executor.execute {
      try {
        val jpeg = jpeg(Uri.parse(uri), longestSide.roundToInt(), (quality * 100).roundToInt().coerceIn(0, 100))
        promise.resolve(Base64.encodeToString(jpeg, Base64.NO_WRAP))
      } catch (error: Throwable) {
        promise.reject("stream_agents_photo", "the photo at $uri could not be read", error)
      }
    }
  }

  fun copyPhoto(uri: String, name: String, promise: Promise) {
    executor.execute {
      try {
        val folder = File(File(context.cacheDir, SHARED_FOLDER), UUID.randomUUID().toString())
        check(folder.mkdirs()) { "the folder for the copy could not be made" }
        val copy = File(folder, File(name).name)
        read(uri).use { source -> copy.outputStream().use { source.copyTo(it) } }
        promise.resolve(Uri.fromFile(copy).toString())
      } catch (error: Throwable) {
        promise.reject("stream_agents_photo", "the photo could not be copied", error)
      }
    }
  }

  fun sharePhoto(uri: String, activity: Activity?, promise: Promise) {
    try {
      val copy = File(requireNotNull(Uri.parse(uri).path))
      val shared = FileProvider.getUriForFile(context, "${context.packageName}.streamagents.photos", copy)
      val send = Intent(Intent.ACTION_SEND).apply {
        type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(copy.extension.lowercase()) ?: "image/*"
        putExtra(Intent.EXTRA_STREAM, shared)
        clipData = ClipData.newRawUri(null, shared)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      requireNotNull(activity) { "there is no screen to share from" }
        .startActivity(Intent.createChooser(send, null))
      promise.resolve(null)
    } catch (error: Throwable) {
      promise.reject("stream_agents_photo", "the photo could not be shared", error)
    }
  }

  fun invalidate() {
    executor.shutdownNow()
  }

  private fun jpeg(uri: Uri, longestSide: Int, quality: Int): ByteArray {
    val bitmap = opaque(decode(uri, longestSide))
    try {
      val out = ByteArrayOutputStream()
      check(bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)) { "the photo could not be encoded" }
      return out.toByteArray()
    } finally {
      bitmap.recycle()
    }
  }

  private fun decode(uri: Uri, longestSide: Int): Bitmap =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
        val scale = min(1.0, longestSide.toDouble() / max(info.size.width, info.size.height))
        decoder.setTargetSize(
          max(1, (info.size.width * scale).roundToInt()),
          max(1, (info.size.height * scale).roundToInt()),
        )
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      }
    } else {
      decodeSampled(uri, longestSide)
    }

  private fun decodeSampled(uri: Uri, longestSide: Int): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
    val longest = max(bounds.outWidth, bounds.outHeight)
    check(longest > 0) { "the photo could not be decoded" }
    var sample = 1
    while (longest / (sample * 2) >= longestSide) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    val sampled = open(uri).use { BitmapFactory.decodeStream(it, null, options) }
      ?: error("the photo could not be decoded")
    val rotation = open(uri).use { rotationOf(it) }
    val scale = min(1f, longestSide.toFloat() / max(sampled.width, sampled.height))
    if (rotation == 0 && scale == 1f) return sampled
    val matrix = Matrix().apply {
      postScale(scale, scale)
      postRotate(rotation.toFloat())
    }
    val turned = Bitmap.createBitmap(sampled, 0, 0, sampled.width, sampled.height, matrix, true)
    if (turned !== sampled) sampled.recycle()
    return turned
  }

  private fun rotationOf(stream: InputStream): Int =
    when (ExifInterface(stream).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90
      ExifInterface.ORIENTATION_ROTATE_180 -> 180
      ExifInterface.ORIENTATION_ROTATE_270 -> 270
      else -> 0
    }

  private fun opaque(bitmap: Bitmap): Bitmap {
    if (!bitmap.hasAlpha()) return bitmap
    val opaque = Bitmap.createBitmap(bitmap.width, bitmap.height, Bitmap.Config.ARGB_8888)
    Canvas(opaque).apply {
      drawColor(Color.WHITE)
      drawBitmap(bitmap, 0f, 0f, null)
    }
    bitmap.recycle()
    return opaque
  }

  private fun read(uri: String): InputStream =
    when {
      uri.startsWith("data:") ->
        ByteArrayInputStream(Base64.decode(uri.substringAfter(','), Base64.DEFAULT))
      uri.startsWith("http://") || uri.startsWith("https://") ->
        URL(uri).openConnection().apply {
          connectTimeout = TIMEOUT_MS
          readTimeout = TIMEOUT_MS
        }.getInputStream()
      else -> open(Uri.parse(uri))
    }

  private fun open(uri: Uri): InputStream =
    context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException(uri.toString())

  companion object {
    const val NAME = "StreamAgentsPhotos"
    private const val SHARED_FOLDER = "stream-agents-photos"
    private const val TIMEOUT_MS = 30_000
  }
}
