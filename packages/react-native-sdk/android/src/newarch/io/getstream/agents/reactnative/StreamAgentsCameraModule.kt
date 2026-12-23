package io.getstream.agents.reactnative

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import io.getstream.agents.reactnative.camera.StreamAgentsCamera

/**
 * The `StreamAgentsCamera` TurboModule (`NativeStreamAgentsCamera.ts`): this device's camera for
 * the agent to look through on a voice call. The implementation is in [StreamAgentsCamera].
 */
class StreamAgentsCameraModule(
  reactContext: ReactApplicationContext,
) : NativeStreamAgentsCameraSpec(reactContext) {
  override fun getName(): String = NAME

  /** Sends the camera's events to this module's JS. */
  private val emit: (String, WritableMap) -> Unit = { eventName, payload ->
    if (reactApplicationContext.hasActiveReactInstance()) {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(eventName, payload)
    }
  }

  override fun initialize() {
    super.initialize()
    StreamAgentsCamera.attach(emit)
  }

  override fun invalidate() {
    super.invalidate()
    // JS went away, such as on a reload: nobody is left to turn the camera off.
    StreamAgentsCamera.detach(emit)
  }

  override fun requestPermission(promise: Promise) {
    promise.resolve(StreamAgentsCamera.permission(reactApplicationContext))
  }

  override fun start(
    every: Double,
    longestSide: Double,
    quality: Double,
    keep: Double,
    promise: Promise,
  ) = StreamAgentsCamera.start(reactApplicationContext, every, longestSide, quality, keep, promise)

  override fun stop() = StreamAgentsCamera.stop()

  override fun jpeg(id: Double, promise: Promise) = StreamAgentsCamera.jpeg(id, promise)

  // Android's NativeEventEmitter never calls these: events go out while the camera is on.
  override fun addListener(eventName: String) = Unit

  override fun removeListeners(count: Double) = Unit

  companion object {
    const val NAME = StreamAgentsCamera.NAME
  }
}
