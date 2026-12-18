package io.getstream.agents.reactnative.audio

import java.util.concurrent.CopyOnWriteArraySet

/**
 * Who holds the audio for a call, read by dictation (D9): a live voice call holds it alone, so
 * dictation is refused with the code `voice-active` from the moment a call starts taking it until
 * it has handed it back.
 *
 * Both live in this library, so dictation reads it directly, unlike on iOS, where the two are
 * compiled independently and dictation looks the class up by name.
 */
object StreamAgentsAudioOwnership {

  @Volatile
  @JvmStatic
  var isVoiceActive: Boolean = false
    internal set

  private val voiceWillStartListeners = CopyOnWriteArraySet<Runnable>()

  /**
   * Runs [listener] on the main thread when a voice call starts taking the audio, after
   * [isVoiceActive] is set. The call goes on once every listener has returned, so a listener that
   * stops dictation synchronously has stopped it before the call routes its audio.
   */
  fun addVoiceWillStartListener(listener: Runnable) {
    voiceWillStartListeners.add(listener)
  }

  fun removeVoiceWillStartListener(listener: Runnable) {
    voiceWillStartListeners.remove(listener)
  }

  /** On the main thread, from [StreamAgentsAudioController.start]. */
  internal fun notifyVoiceWillStart() {
    for (listener in voiceWillStartListeners) {
      listener.run()
    }
  }
}
