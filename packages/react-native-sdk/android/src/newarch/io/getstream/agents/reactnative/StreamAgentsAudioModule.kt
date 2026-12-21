package io.getstream.agents.reactnative

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import io.getstream.agents.reactnative.audio.StreamAgentsAudioController
import io.getstream.agents.reactnative.audio.StreamAgentsAudioOwnership

/**
 * The `StreamAgentsAudio` TurboModule behind voice on `@stream-io/stream-agents/voice`
 * (`NativeStreamAgentsAudio.ts`). The implementation is in [StreamAgentsAudioController].
 */
class StreamAgentsAudioModule(
  reactContext: ReactApplicationContext,
) : NativeStreamAgentsAudioSpec(reactContext) {
  private val controller =
    StreamAgentsAudioController(reactContext) { eventName, payload ->
      // Thermal and power events can come before JS is up, or after it has gone.
      if (reactApplicationContext.hasActiveReactInstance()) {
        reactApplicationContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(eventName, payload)
      }
    }

  override fun getName(): String = NAME

  override fun initialize() {
    super.initialize()
    controller.initialize()
  }

  override fun invalidate() {
    super.invalidate()
    controller.invalidate()
  }

  override fun start(options: ReadableMap?, promise: Promise) = controller.start(options, promise)

  override fun stop(promise: Promise) = controller.stop(promise)

  override fun isActive(): Boolean = StreamAgentsAudioOwnership.isVoiceActive

  override fun setSpeakerOn(on: Boolean) = controller.setSpeakerOn(on)

  override fun currentRoute(): String = controller.currentRoute()

  override fun deviceDetails(): WritableMap = controller.deviceDetails()

  override fun deviceState(): WritableMap = controller.deviceState()

  // Android's NativeEventEmitter never calls these: the device's state is observed from
  // `initialize` to `invalidate`, and the call's events only while a call is live.
  override fun addListener(eventName: String) = Unit

  override fun removeListeners(count: Double) = Unit

  companion object {
    const val NAME = StreamAgentsAudioController.NAME
  }
}
