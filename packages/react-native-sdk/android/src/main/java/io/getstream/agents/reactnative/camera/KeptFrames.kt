package io.getstream.agents.reactnative.camera

import android.os.SystemClock

/**
 * What the camera showed lately, kept on this device until the agent asks: the newest [keep]
 * JPEGs, one taken every [everyMs]. Stream Agents Android's `CameraFrames` without the selection,
 * which `@stream-io/stream-agents`' own `CameraFrames` does in JS: this hands out each frame's id
 * and when it was taken, and the JPEG only when asked for it by id. Any thread.
 */
internal class KeptFrames(
  private val everyMs: Long,
  private val keep: Int,
  /** The clock frames are dated by: Unix milliseconds, as the router's `at_ms` is. */
  private val now: () -> Long = { System.currentTimeMillis() },
  /** The clock frames are spaced by, which never jumps. */
  private val elapsed: () -> Long = { SystemClock.elapsedRealtime() },
) {
  class Frame(val id: Int, val capturedAt: Long, val jpeg: ByteArray)

  /** A frame [due] said to take, which [keep] records unless [clear] was called since. */
  class Due(val at: Long, val generation: Int)

  private val lock = Any()
  private val kept = ArrayDeque<Frame>()
  private var lastDue: Long? = null
  private var counter = 0
  private var generation = 0

  /**
   * Whether a frame is due now, and if so the moment it counts as taken. The next is due
   * [everyMs] later, whether or not this one is kept.
   */
  fun due(): Due? =
    synchronized(lock) {
      val at = elapsed()
      val last = lastDue
      if (last != null && at - last < everyMs) return null
      lastDue = at
      Due(now(), generation)
    }

  /** Keeps the frame [due] asked for, unless [clear] was called in between, and returns it. */
  fun keep(due: Due, jpeg: ByteArray): Frame? =
    synchronized(lock) {
      if (due.generation != generation) return null
      counter++
      val frame = Frame(counter, due.at, jpeg)
      kept.addLast(frame)
      while (kept.size > keep) kept.removeFirst()
      frame
    }

  /** The frame [id], while it is still kept. */
  fun get(id: Int): Frame? = synchronized(lock) { kept.firstOrNull { it.id == id } }

  /** Forgets every frame, for a camera turned off: what it showed before is not what it shows. */
  fun clear() {
    synchronized(lock) {
      kept.clear()
      lastDue = null
      generation++
    }
  }
}
