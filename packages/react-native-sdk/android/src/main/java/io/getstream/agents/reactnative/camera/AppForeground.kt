package io.getstream.agents.reactnative.camera

import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner

/**
 * Calls [onBackground] when the app goes to the background: `ProcessLifecycleOwner`'s `ON_STOP`,
 * which it sends 700 ms after the last activity stops, so turning the screen does not count. The
 * camera is turned off there, since Android takes it from an app in the background anyway. Main
 * thread only.
 */
internal class AppForeground(private val onBackground: () -> Unit) {
  private val observer =
    object : DefaultLifecycleObserver {
      override fun onStop(owner: LifecycleOwner) = onBackground()
    }

  /** Starts listening. Starting again changes nothing. */
  fun start() {
    ProcessLifecycleOwner.get().lifecycle.addObserver(observer)
  }

  /** Stops listening. Stopping again changes nothing. */
  fun stop() {
    ProcessLifecycleOwner.get().lifecycle.removeObserver(observer)
  }
}
