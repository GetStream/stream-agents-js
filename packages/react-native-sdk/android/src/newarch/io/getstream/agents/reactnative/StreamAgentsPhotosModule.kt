package io.getstream.agents.reactnative

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import io.getstream.agents.reactnative.photos.StreamAgentsPhotosController

class StreamAgentsPhotosModule(
  reactContext: ReactApplicationContext,
) : NativeStreamAgentsPhotosSpec(reactContext) {
  private val controller = StreamAgentsPhotosController(reactContext)

  override fun getName(): String = NAME

  override fun invalidate() {
    super.invalidate()
    controller.invalidate()
  }

  override fun shrinkPhoto(uri: String, longestSide: Double, quality: Double, promise: Promise) =
    controller.shrinkPhoto(uri, longestSide, quality, promise)

  companion object {
    const val NAME = StreamAgentsPhotosController.NAME
  }
}
